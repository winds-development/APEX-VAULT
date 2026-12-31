// Antinuke + Automod + server logs
const fs = require('fs');
const db = require('./db');
const path = require('path');
const { Events, AuditLogEvent, EmbedBuilder, PermissionFlagsBits: P, escapeMarkdown } = require('discord.js');

const LOG_CHANNEL = '1586236515720368139';
const DB = path.join(__dirname, 'security.json');
const RED = 0xed4245, DARK = 0x010101, GREEN = 0x57f287;
const DANGER = {
  [AuditLogEvent.ChannelDelete]: 'channel delete', [AuditLogEvent.ChannelCreate]: 'channel create',
  [AuditLogEvent.RoleDelete]: 'role delete', [AuditLogEvent.RoleCreate]: 'role create',
  [AuditLogEvent.MemberBanAdd]: 'ban', [AuditLogEvent.MemberKick]: 'kick',
  [AuditLogEvent.WebhookCreate]: 'webhook create', [AuditLogEvent.BotAdd]: 'bot add'
};
const defaults = () => ({
  antinuke: { on: false, limit: 3, whitelist: [] },
  automod: { on: false, invite: true, link: false, spam: true, mention: true, words: [] }
});

module.exports = (client, PREFIX) => {
  const load = () => (db.has(DB) ? JSON.parse(db.read(DB)) : {});
  const config = (guildId) => load()[guildId] || defaults();
  const save = (guildId, data) => db.write(DB, JSON.stringify({ ...load(), [guildId]: data }, null, 2));

  async function log(guild, title, text, color = DARK) {
    const channel = guild.channels.cache.get(LOG_CHANNEL);
    if (!channel) return;
    const embed = new EmbedBuilder().setColor(color).setTitle(title).setDescription(text.slice(0, 4000)).setTimestamp();
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch((e) => console.error('Log:', e.message));
  }
  const reply = (msg, title, text) => msg.reply({
    embeds: [new EmbedBuilder().setColor(DARK).setTitle(title).setDescription(text)],
    allowedMentions: { parse: [], repliedUser: false }
  });
  const flag = (v) => (v ? '`ON`' : '`OFF`');

  // ----- commands -----
  client.on(Events.MessageCreate, async (msg) => {
    if (msg.author.bot || !msg.guild || !msg.content.startsWith(PREFIX)) return;
    const [cmd, sub = 'status', ...rest] = msg.content.slice(PREFIX.length).trim().split(/\s+/);
    const name = cmd?.toLowerCase();
    if (name !== 'antinuke' && name !== 'automod') return;
    const data = config(msg.guild.id);
    const action = sub.toLowerCase();
    try {
      if (name === 'antinuke') {
        if (msg.author.id !== msg.guild.ownerId) return await reply(msg, 'Antinuke', 'Only the **server owner** can use this.');
        const an = data.antinuke;
        const target = msg.mentions.users.first()?.id || rest[0]?.match(/^\d{17,20}$/)?.[0];
        if (action === 'on' || action === 'off') an.on = action === 'on';
        else if (action === 'limit' && Number(rest[0]) >= 1 && Number(rest[0]) <= 20) an.limit = Math.floor(Number(rest[0]));
        else if (action === 'whitelist' && target) an.whitelist = [...new Set([...an.whitelist, target])];
        else if (action === 'unwhitelist' && target) an.whitelist = an.whitelist.filter((id) => id !== target);
        else if (action !== 'status') return await reply(msg, 'Antinuke', `\`${PREFIX}antinuke on | off | status | limit 3 | whitelist @user | unwhitelist @user\``);
        save(msg.guild.id, data);
        await reply(msg, 'Antinuke', `Status: ${flag(an.on)}\nLimit: \`${an.limit}\` actions per minute\nWhitelist: ${an.whitelist.map((id) => `<@${id}>`).join(' ') || 'none'}`);
      } else {
        if (!msg.member.permissions.has(P.ManageGuild)) return await reply(msg, 'Automod', 'You need **Manage Server**.');
        const am = data.automod;
        if (action === 'on' || action === 'off') am.on = action === 'on';
        else if (['invite', 'link', 'spam', 'mention'].includes(action) && ['on', 'off'].includes(rest[0])) am[action] = rest[0] === 'on';
        else if (action === 'word' && rest[0] === 'add' && rest[1]) am.words = [...new Set([...am.words, rest.slice(1).join(' ').toLowerCase()])];
        else if (action === 'word' && rest[0] === 'remove') am.words = am.words.filter((w) => w !== rest.slice(1).join(' ').toLowerCase());
        else if (action !== 'status') return await reply(msg, 'Automod', `\`${PREFIX}automod on | off | status\`\n\`${PREFIX}automod invite|link|spam|mention on|off\`\n\`${PREFIX}automod word add|remove <word>\``);
        save(msg.guild.id, data);
        await reply(msg, 'Automod', `Status: ${flag(am.on)}\nAnti invite: ${flag(am.invite)}\nAnti link: ${flag(am.link)}\nAnti spam: ${flag(am.spam)}\nMass mention: ${flag(am.mention)}\nBlocked words: \`${am.words.length}\``);
      }
      if (action !== 'status') await log(msg.guild, 'Security Setting Changed', `${msg.author} used \`${escapeMarkdown(msg.content.slice(0, 200))}\``);
    } catch (e) { console.error('Security cmd:', e); }
  });

  // ----- automod -----
  const recent = new Map();
  client.on(Events.MessageCreate, async (msg) => {
    if (msg.author.bot || !msg.member) return;
    const am = config(msg.guild.id).automod;
    if (!am.on || msg.member.permissions.has(P.ManageMessages)) return;
    const [kind, owner] = msg.channel.topic?.split(':') || [];
    const ownSlot = kind === 'slot' && owner === msg.author.id;
    const text = msg.content.toLowerCase();
    let reason;
    if (am.invite && /(discord\.gg|discord(app)?\.com\/invite)\/\S+/.test(text)) reason = 'invite link';
    else if (am.link && !ownSlot && kind !== 'ticket' && /https?:\/\/\S+/.test(text)) reason = 'link';
    else if (am.words.some((w) => text.includes(w))) reason = 'blocked word';
    else if (am.mention && msg.mentions.users.size + msg.mentions.roles.size > 5) reason = 'mass mention';
    else if (am.spam && kind !== 'ticket') {
      const key = `${msg.guild.id}:${msg.author.id}`;
      const times = [...(recent.get(key) || []), Date.now()].filter((t) => Date.now() - t < 5000);
      recent.set(key, times);
      if (times.length >= 6) { reason = 'spam'; recent.delete(key); }
    }
    if (!reason) return;
    await msg.delete().catch(() => {});
    if (reason === 'spam') await msg.member.timeout(5 * 60000, 'Automod: spam').catch((e) => console.error('Timeout:', e.message));
    const warn = await msg.channel.send({ content: `${msg.author}, your message was blocked: **${reason}**.`, allowedMentions: { users: [msg.author.id] } }).catch(() => null);
    if (warn) setTimeout(() => warn.delete().catch(() => {}), 5000);
    await log(msg.guild, 'Automod', `**User:** ${msg.author} (${msg.author.id})\n**Channel:** ${msg.channel}\n**Reason:** ${reason}\n**Message:** ${escapeMarkdown(msg.content.slice(0, 1000))}`, RED);
  });

  // ----- antinuke -----
  const hits = new Map();
  client.on(Events.GuildAuditLogEntryCreate, async (entry, guild) => {
    const what = DANGER[entry.action];
    const userId = entry.executorId;
    const an = config(guild.id).antinuke;
    if (!what || !an.on || !userId || userId === guild.ownerId || userId === client.user.id || an.whitelist.includes(userId)) return;
    const key = `${guild.id}:${userId}`;
    const list = [...(hits.get(key) || []), Date.now()].filter((t) => Date.now() - t < 60000);
    hits.set(key, list);
    const botAdd = entry.action === AuditLogEvent.BotAdd;
    if (!botAdd && list.length < an.limit) return;
    hits.delete(key);
    let result = 'Roles removed';
    try {
      if (botAdd) await guild.members.kick(entry.targetId, 'Antinuke: unapproved bot');
      const member = await guild.members.fetch(userId);
      if (member.user.bot) { await member.kick('Antinuke'); result = 'Bot kicked'; }
      else await member.roles.set(member.roles.cache.filter((r) => r.managed), 'Antinuke');
    } catch (e) { result = `Action failed: ${e.message}`; }
    await log(guild, 'Antinuke Triggered', `**User:** <@${userId}> (${userId})\n**Action:** ${what}\n**Result:** ${result}`, RED);
  });

  // ----- server logs -----
  const who = (user) => `${user} (${user.tag} | ${user.id})`;
  client.on(Events.GuildMemberAdd, (m) => log(m.guild, 'Member Joined', who(m.user), GREEN));
  client.on(Events.GuildMemberRemove, (m) => log(m.guild, 'Member Left', who(m.user), RED));
  client.on(Events.GuildBanAdd, (b) => log(b.guild, 'Member Banned', who(b.user), RED));
  client.on(Events.GuildBanRemove, (b) => log(b.guild, 'Member Unbanned', who(b.user), GREEN));
  client.on(Events.ChannelCreate, (c) => log(c.guild, 'Channel Created', `#${c.name} (${c.id})`, GREEN));
  client.on(Events.ChannelDelete, (c) => c.guild && log(c.guild, 'Channel Deleted', `#${c.name} (${c.id})`, RED));
  client.on(Events.GuildRoleCreate, (r) => log(r.guild, 'Role Created', `${r.name} (${r.id})`, GREEN));
  client.on(Events.GuildRoleDelete, (r) => log(r.guild, 'Role Deleted', `${r.name} (${r.id})`, RED));
  client.on(Events.MessageDelete, (m) => {
    if (!m.guild || !m.author || m.author.bot || m.channelId === LOG_CHANNEL) return;
    log(m.guild, 'Message Deleted', `**User:** ${who(m.author)}\n**Channel:** <#${m.channelId}>\n**Message:** ${escapeMarkdown(m.content || '(attachment)')}`, RED);
  });
  client.on(Events.MessageUpdate, (before, after) => {
    if (!after.guild || after.author?.bot || before.partial || before.content === after.content) return;
    log(after.guild, 'Message Edited', `**User:** ${who(after.author)}\n**Channel:** <#${after.channelId}>\n**Before:** ${escapeMarkdown(before.content.slice(0, 1500))}\n**After:** ${escapeMarkdown(after.content.slice(0, 1500))}`);
  });
};
