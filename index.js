require('dotenv').config();
const fs = require('fs');
const db = require('./db');
const path = require('path');
const {
  Client, GatewayIntentBits, Events, MessageFlags, ContainerBuilder, SectionBuilder,
  TextDisplayBuilder, ThumbnailBuilder, SeparatorBuilder, ActionRowBuilder,
  StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, OAuth2Scopes, PermissionFlagsBits, EmbedBuilder, version,
  ModalBuilder, LabelBuilder, TextInputBuilder, TextInputStyle, FileUploadBuilder, escapeMarkdown, ChannelType, ActivityType
} = require('discord.js');

const PREFIX = '.'; // change prefix here
const SUPPORT = 'https://discord.gg/QuZ5RHaQtP';
const HOUSE = '<:House:1549133353297649677>';
const DOT = '<:glowing_dot_white:1550101471779889176>';

const BOT_COMMANDS = {
  help: 'Help menu',
  ping: 'Bot latency',
  uptime: 'Online time',
  botinfo: 'Bot information',
  stats: 'Servers, users, memory',
  invite: 'Invite the bot',
  support: 'Support server',
  say: 'Send a message as the bot',
  embed: 'Send an embed: title | text | image link'
};

const CATEGORIES = {
  find:   { name: 'FIND CMD',   commands: [PREFIX + 'find <product>'] },
  bot:    { name: 'BOT CMD',    commands: Object.keys(BOT_COMMANDS).map((c) => PREFIX + c) },
  ticket: { name: 'TICKET CMD', commands: [PREFIX + 'ticket'] },
  slot:   { name: 'SLOT CMD',   commands: [PREFIX + 'slot add'] },
  report: { name: 'REPORT CMD', commands: [PREFIX + 'report'] },
  security: { name: 'SECURITY CMD', commands: [PREFIX + 'antinuke', PREFIX + 'automod'] }
};

const text = (content) => new TextDisplayBuilder().setContent(content);
const line = () => new SeparatorBuilder().setDivider(true);
const points = (rows) => rows.map((r) => `${DOT} ${r}`).join('\n');
const card = (title, body) => ({
  components: [new ContainerBuilder()
    .addTextDisplayComponents(text(`## ${title}`))
    .addSeparatorComponents(line())
    .addTextDisplayComponents(text(body))],
  flags: MessageFlags.IsComponentsV2
});
const users = (client) => client.guilds.cache.reduce((n, g) => n + g.memberCount, 0).toLocaleString('en-US');
const since = (client) => `<t:${Math.floor(client.readyTimestamp / 1000)}:R>`;

function uptime(ms) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 86400)}d ${Math.floor(s / 3600) % 24}h ${Math.floor(s / 60) % 60}m ${s % 60}s`;
}

function buildHelp(guild, ownerId, time = Date.now()) {
  const logo = guild.iconURL({ size: 256 }) || guild.client.user.displayAvatarURL({ size: 256 });
  const box = new ContainerBuilder()
    .addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(text('# APEX VAULT™ - Help'))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(logo)))
    .addSeparatorComponents(line())
    .addTextDisplayComponents(text(`**${HOUSE} Main Features -**`));

  for (const [key, cat] of Object.entries(CATEGORIES)) {
    box.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`help:${key}:${ownerId}`)
        .setPlaceholder(cat.name)
        .addOptions(cat.commands.map((c, i) => ({
          label: c, value: String(i),
          ...(key === 'bot' && { description: Object.values(BOT_COMMANDS)[i] })
        })))
    ));
  }

  box.addSeparatorComponents(line())
    .addTextDisplayComponents(text(`APEX VAULT™ by WINDS -DEV™ | <t:${Math.floor(time / 1000)}:F>`));

  const support = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel('Support link').setStyle(ButtonStyle.Link).setURL(SUPPORT)
  );
  return { components: [box, support], flags: MessageFlags.IsComponentsV2 };
}

const PRESENCE = { status: 'dnd', activities: [{ name: 'Team - APEX VAULT™', type: ActivityType.Watching }] };

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration],
  presence: PRESENCE
});

client.once(Events.ClientReady, async (c) => {
  console.log(`Online as ${c.user.tag} | prefix ${PREFIX}`);
  c.user.setPresence(PRESENCE);
  startPanels().catch(console.error);
  if (c.user.username !== 'APEX VAULT™') {
    await c.user.setUsername('APEX VAULT™').catch((e) => console.error('Name not changed:', e.message));
  }
});

// ---------- FIND ----------
const VIP_CATEGORY = '1585962500376105152';
const SILVER_CATEGORY = '1585962582718554222';
const MAX_RESULTS = 8; // per section
const busy = new Set();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SMALL = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ';
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' };

// ----- smart matching -----
// Any word works on its own. This list only adds short forms: add more as [pattern, word]
const ALIASES = [
  [/\b(own|self|your|ur) (acc|account|id)\b/g, 'ownacc'],
  [/\b(acc|account)\b/g, 'id'],
  [/\b(virtual (credit |debit )?card)\b/g, 'vcc'],
  [/\b(nf|netflx)\b/g, 'netflix'],
  [/\b(yt|you tube)\b/g, 'youtube'],
  [/\b(amazon prime( video)?|prime video|amazon)\b/g, 'prime'],
  [/\b(jio ?hotstar|disney hotstar)\b/g, 'hotstar'],
  [/\bsony liv\b/g, 'sonyliv'],
  [/\b(spoti|spotfy)\b/g, 'spotify'],
  [/\b(chat gpt|gpt)\b/g, 'chatgpt'],
  [/\b(deco|decor)\b/g, 'decoration'],
  [/\b(mem|memb)\b/g, 'member'],
  [/\b(prem|premum)\b/g, 'premium'],
  [/\bnitor\b/g, 'nitro']
];
// searching the left word also matches any of the right ones
const GROUPS = { ott: ['ott', 'netflix', 'prime', 'hotstar', 'sonyliv', 'zee5', 'crunchyroll'] };

function words(str) {
  let t = str.replace(/<a?:\w+:\d+>|<[@#][!&]?\d+>|https?:\/\/\S+/g, ' ')
    .normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  t = [...t].map((c) => (SMALL.includes(c) ? String.fromCharCode(97 + SMALL.indexOf(c)) : c)).join('');
  t = t.replace(/([a-z]{3,})(?=\d+ ?(m|month|months|y|year)\b)/g, '$1 ')
    .replace(/(\d+)[ -]*(years?|yrs?|y)\b/g, (_, n) => ` ${n * 12}m `)
    .replace(/(\d+)[ -]*(months?|mnths?|mon|mo|m)\b/g, ' $1m ')
    .replace(/(\d+)[ -]*(days?|d)\b/g, ' $1d ');
  t = t.split(/[^\p{L}\p{N}@$]+/u).filter(Boolean).map((w) => {
    if (/^\d+[mdkx]?$/.test(w) || !/[a-z]/.test(w)) return w;
    const x = w.replace(/[013457@$]/g, (c) => LEET[c]);
    return x.length > 3 && x.endsWith('s') && !x.endsWith('ss') ? x.slice(0, -1) : x;
  }).join(' ');
  for (const [pattern, word] of ALIASES) t = t.replace(pattern, word);
  return t.split(' ').filter(Boolean);
}

// every searched word must be present, in any order
const matches = (query, have) => query.every((q) =>
  (GROUPS[q] || [q]).some((g) => have.some((w) => w === g || (g.length >= 4 && w.startsWith(g)))));

// check line by line, with the heading of the same paragraph
const textMatches = (query, content) => content.split(/\n\s*\n/).some((block) => {
  const lines = block.split('\n').filter((l) => l.trim());
  return lines.some((l) => matches(query, words(`${lines[0]}\n${l}`)));
});

const emoji = (guild, name) => client.emojis.cache.find((e) => e.name === name)?.toString() || '💎';

// all readable text: message, embeds, containers and forwarded messages
function messageText(m) {
  const out = [m.content];
  for (const e of m.embeds || []) {
    out.push([e.author?.name, e.title, e.description,
      ...(e.fields || []).map((f) => `${f.name}\n${f.value}`), e.footer?.text].filter(Boolean).join('\n'));
  }
  const walk = (c) => {
    if (!c) return;
    if (typeof c.content === 'string') out.push(c.content);
    (c.components || []).forEach(walk);
    walk(c.accessory);
  };
  (m.components || []).forEach((c) => walk(c.toJSON ? c.toJSON() : c));
  m.messageSnapshots?.forEach((snap) => out.push(messageText(snap)));
  return out.filter(Boolean).join('\n\n');
}

async function searchCategory(msg, categoryId, key) {
  const channels = [...msg.guild.channels.cache.filter((c) =>
    c.parentId === categoryId && c.isTextBased() &&
    c.permissionsFor(msg.member)?.has(PermissionFlagsBits.ViewChannel)
  ).values()].sort((a, b) => a.rawPosition - b.rawPosition);

  const byName = [];
  const byMessage = [];
  for (const channel of channels) {
    if (matches(key, words(channel.name))) { byName.push(channel); continue; }
    const messages = await channel.messages.fetch({ limit: 100 }).catch(() => null);
    const found = messages?.some((m) => {
      // skip commands and the bot's own cards (help, find results)
      if (m.content.startsWith(PREFIX)) return false;
      if (m.author.id === client.user.id && m.flags.has(MessageFlags.IsComponentsV2)) return false;
      return textMatches(key, messageText(m));
    });
    if (found) byMessage.push(channel);
  }
  return [...byName, ...byMessage].slice(0, MAX_RESULTS);
}

async function find(msg, query) {
  const key = words(query);
  const reply = (body) => ({ ...card('Find', body), allowedMentions: { parse: [], repliedUser: false } });
  if (key.join('').length < 2) return msg.reply(reply(`${DOT} Use \`${PREFIX}find <product>\``));
  if (busy.has(msg.author.id)) return;
  busy.add(msg.author.id);
  try {
    const search = Promise.all([
      searchCategory(msg, VIP_CATEGORY, key),
      searchCategory(msg, SILVER_CATEGORY, key)
    ]);
    search.catch(() => {});

    const out = await msg.reply(reply('<a:Red_Loading:1487006448259960934> **Searching for your query..**'));
    await sleep(3000);
    await out.edit(reply('<a:Orange_Loading:1487006762052620348> **Finding the best dealers for you...**'));
    await sleep(3000);
    await out.edit(reply('<a:online:1487006145477476435> **Best Products & Dealer are reaching to you...**'));
    await sleep(3000);
    const [vip, silver] = await search;

    const label = query.replace(/[\[\]()`*_<>]/g, '').slice(0, 40);
    const list = (items) => items.length
      ? items.map((c) => `• ${c.name} - [${label}](https://discord.com/channels/${c.guildId}/${c.id})`).join('\n')
      : '• No results found';

    const box = new ContainerBuilder()
      .addTextDisplayComponents(text("<a:Loading:1585961910858293260> **Here's the best results for your search -**"))
      .addSeparatorComponents(line())
      .addTextDisplayComponents(text(`${emoji(msg.guild, 'pixeldiamond')} **__VIP Products & Dealers__ -**\n\n${list(vip)}`))
      .addSeparatorComponents(line())
      .addTextDisplayComponents(text(`${emoji(msg.guild, 'diamond')} **__Silver Products & Dealers__ -**\n\n${list(silver)}`))
      .addSeparatorComponents(line())
      .addTextDisplayComponents(text('-# Use MM for the secure deal or We will not be responsible for the scam.'));
    await out.edit({ components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
  } finally {
    busy.delete(msg.author.id);
  }
}

// ---------- SLOTS ----------
const SLOT_ROLE = '1585703161954435184'; // can add slots + no-prefix
const SLOT_TIERS = {
  vip:    { label: 'VIP',    category: VIP_CATEGORY,    here: 3, everyone: 1, names: ['premium', 'vip', 'v'] },
  silver: { label: 'Silver', category: SILVER_CATEGORY, here: 2, everyone: 0, names: ['silver', 's', 'normal'] }
};
const UNITS = { h: 3600000, d: 86400000, w: 604800000, m: 2592000000, mo: 2592000000, y: 31536000000 };
const adding = new Set();

let canvas = null;
try {
  canvas = require('@napi-rs/canvas');
  for (const f of ['/system/fonts/Roboto-Regular.ttf', '/system/fonts/DroidSans.ttf']) {
    if (fs.existsSync(f)) { canvas.GlobalFonts.registerFromPath(f, 'Card'); break; }
  }
} catch { console.log('Slot card image off (npm install @napi-rs/canvas)'); }

const date = (ms) => new Date(ms).toLocaleDateString('en-GB',
  { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

let gifenc = null;
try { gifenc = require('gifenc'); } catch { console.log('Animation off (npm install gifenc)'); }

const daysLeft = (end) => Math.max(0, Math.ceil((end - Date.now()) / 86400000));
const CARD_VERSION = 4; // raise this to redraw all slot cards
const drawCard = canvas && require('./card')(canvas, gifenc);

// your templates: VIP = red, Silver = blue
const slotCard = (user, tier, start, end) => drawCard({
  user, vip: tier.label === 'VIP', start: date(start), end: date(end), days: daysLeft(end),
  pings: `${tier.here}x @here${tier.everyone ? ` + ${tier.everyone}x @everyone` : ''}`
});

// ---------- DAILY CARD UPDATE ----------
const CARD_DB = path.join(__dirname, 'cards.json');
let refreshing = false;

async function refreshCards() {
  if (!canvas || refreshing) return;
  refreshing = true;
  try {
    const saved = db.has(CARD_DB) ? JSON.parse(db.read(CARD_DB)) : {};
    for (const channel of client.channels.cache.values()) {
      const [kind, ownerId, tierKey, end] = channel.topic?.split(':') || [];
      const tier = SLOT_TIERS[tierKey];
      if (kind !== 'slot' || !tier || saved[channel.id] === `${CARD_VERSION}:${daysLeft(Number(end))}`) continue;
      try {
        const first = await channel.messages.fetch({ after: channel.id, limit: 10 });
        const message = first.find((m) => m.author.id === client.user.id && m.embeds[0]?.title?.endsWith(' Slot'));
        if (!message) continue;
        const user = await client.users.fetch(ownerId);
        const banner = await slotCard(user, tier, channel.createdTimestamp, Number(end));
        const embed = EmbedBuilder.from(message.embeds[0]).setImage(`attachment://${banner.name}`);
        await message.edit({ embeds: [embed], files: [banner], attachments: [] });
        saved[channel.id] = `${CARD_VERSION}:${daysLeft(Number(end))}`;
        db.write(CARD_DB, JSON.stringify(saved));
      } catch (e) { console.error('Card update:', channel.name, e.message); }
    }
  } finally {
    refreshing = false;
  }
}

client.once(Events.ClientReady, () => {
  refreshCards().catch(console.error);
  setInterval(() => refreshCards().catch(console.error), 15 * 60 * 1000);
});

async function addSlot(msg, args) {
  const say = (body) => msg.reply({ ...card('Slot', body), allowedMentions: { parse: [], repliedUser: false } });
  if (!msg.member.roles.cache.has(SLOT_ROLE)) return say(`${DOT} You cannot use this command.`);
  const [, , type = '', time = ''] = args;
  const key = Object.keys(SLOT_TIERS).find((k) => SLOT_TIERS[k].names.includes(type.toLowerCase()));
  const length = time.toLowerCase().match(/^(\d{1,4})(h|d|w|mo|m|y)$/);
  const member = msg.mentions.members.first();
  if (!key || !length || !Number(length[1]) || !member) {
    return say(`${DOT} \`${PREFIX}slot add vip 30d @user\`\n${DOT} \`${PREFIX}slot add silver 30d @user\``);
  }
  const tier = SLOT_TIERS[key];
  const start = Date.now();
  const end = start + Number(length[1]) * UNITS[length[2]];
  if (end - start > 5 * UNITS.y) return say(`${DOT} Maximum is 5 years.`);
  if (adding.has(member.id)) return;
  adding.add(member.id);
  try {
    const open = msg.guild.channels.cache.find((c) => c.topic?.startsWith(`slot:${member.id}:`) && Number(c.topic.split(':')[3]) > Date.now());
    if (open) return say(`${DOT} This user already has a slot: ${open}`);

    const channel = await msg.guild.channels.create({
      name: member.user.username.slice(0, 90),
      type: ChannelType.GuildText,
      parent: tier.category,
      topic: `slot:${member.id}:${key}:${end}`
    });
    // keeps the category's permissions and adds these on top
    await channel.permissionOverwrites.edit(msg.guild.id, { SendMessages: false });
    await channel.permissionOverwrites.edit(member.id,
      { ViewChannel: true, SendMessages: true, AttachFiles: true, EmbedLinks: true, MentionEveryone: true }, { type: 1 });

    const stamp = (ms) => `\`${new Date(ms).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false })}\` | <t:${Math.floor(ms / 1000)}:F>`;
    const embed = new EmbedBuilder().setColor(0x010101).setTitle(`${tier.label} Slot`)
      .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: 'Slot Owner', value: `• \`${member.user.username}\`\n• \`${member.id}\`` },
        { name: 'Started on', value: stamp(start) },
        { name: 'Expiring on', value: stamp(end) },
        { name: 'Pings (per day)', value: `\`${tier.here}x\` @here\n\`${tier.everyone}x\` @everyone` },
        { name: 'Important', value: '• Follow and respect the slot rules\n• Always accept middleman' });
    const files = [];
    if (canvas) {
      try {
        const banner = await slotCard(member.user, tier, start, end);
        files.push(banner);
        embed.setImage(`attachment://${banner.name}`);
      } catch (e) { console.error('Slot card:', e.message); }
    }
    const rules = msg.guild.channels.cache.find((c) => /slot.*rules/i.test(c.name));
    const components = rules ? [new ActionRowBuilder().addComponents(new ButtonBuilder()
      .setLabel('Slot Rules').setStyle(ButtonStyle.Link).setURL(rules.url))] : [];
    await channel.send({ content: `${member}`, embeds: [embed], files, components, allowedMentions: { users: [member.id] } });
    await syncSlotRoles();
    await say(`${DOT} Slot created: ${channel}`);
  } catch (err) {
    console.error(err);
    await say(`${DOT} Failed. Bot needs Manage Channels and Manage Roles.`);
  } finally {
    adding.delete(member.id);
  }
}

client.on(Events.MessageCreate, async (msg) => {
  if (msg.author.bot || !msg.guild) return;
  if (!msg.content.startsWith(PREFIX)) {
    const first = msg.content.trim().split(/\s+/)[0].toLowerCase();
    const known = [...Object.keys(BOT_COMMANDS), 'find', 'report', 'ticket', 'slot', 'panel', 'antinuke', 'automod'];
    if (!msg.member?.roles.cache.has(SLOT_ROLE) || !known.includes(first)) return;
    msg.content = PREFIX + msg.content.trim();
  }
  const cmd = msg.content.slice(PREFIX.length).trim().split(/\s+/)[0].toLowerCase();
  const args = msg.content.slice(PREFIX.length).trim().split(/\s+/);
  if (cmd === 'slot' && args[1]?.toLowerCase() === 'add') return addSlot(msg, args).catch(console.error);
  if (cmd === 'find') {
    const query = msg.content.slice(PREFIX.length).trim().slice(4).trim();
    return find(msg, query).catch(console.error);
  }
  if (cmd === 'report') return sendReportPanel(msg).catch(console.error);
  if (cmd === 'ticket' || cmd === 'slot') {
    const content = cmd === 'ticket'
      ? `**If you want to create a "Help Ticket" check out <#${PANEL_CHANNEL}> for any kinda support.**`
      : `**If you want to create a "Slot Ticket" check out <#${PANEL_CHANNEL}> to buy or renew a slot.**`;
    return msg.reply({ content, allowedMentions: { parse: [], repliedUser: false } }).catch(console.error);
  }
  if (cmd === 'panel' && msg.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
    const key = msg.content.trim().split(/\s+/)[1]?.toLowerCase();
    return syncPanels(true, Object.hasOwn(PANELS, key) ? [key] : undefined).catch(console.error);
  }
  if (!Object.hasOwn(BOT_COMMANDS, cmd)) return;
  const send = (data) => msg.reply({ ...data, allowedMentions: { repliedUser: false } });

  try {
    if (cmd === 'help') await send(buildHelp(msg.guild, msg.author.id));
    else if (cmd === 'ping') {
      const ws = client.ws.ping < 0 ? 'measuring' : `${client.ws.ping}ms`;
      await send(card('Ping', points([`Message: \`${Date.now() - msg.createdTimestamp}ms\``, `Gateway: \`${ws}\``])));
    }
    else if (cmd === 'uptime') await send(card('Uptime', points([`\`${uptime(client.uptime)}\``, `Online since ${since(client)}`])));
    else if (cmd === 'botinfo') await send(card('Bot Info', points([
      `Name: ${client.user.username}`, `Prefix: \`${PREFIX}\``, 'Developer: WINDS -DEV™',
      `discord.js: \`${version}\``, `Node.js: \`${process.version}\``])));
    else if (cmd === 'stats') await send(card('Stats', points([
      `Servers: \`${client.guilds.cache.size}\``, `Users: \`${users(client)}\``,
      `Memory: \`${(process.memoryUsage().rss / 1048576).toFixed(1)} MB\``, `Uptime: \`${uptime(client.uptime)}\``])));
    else if (cmd === 'invite') {
      const url = client.generateInvite({
        scopes: [OAuth2Scopes.Bot],
        permissions: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.UseExternalEmojis]
      });
      await send(card('Invite', `${DOT} [Add APEX VAULT™](${url})`));
    }
    else if (cmd === 'say' || cmd === 'embed') {
      if (!msg.channel.permissionsFor(msg.member).has(PermissionFlagsBits.ManageMessages)) {
        return await send(card('No Permission', `${DOT} You need **Manage Messages**.`));
      }
      const body = msg.content.slice(PREFIX.length).trim().slice(cmd.length).trim();
      const safe = { parse: [] }; // no @everyone / role pings

      if (cmd === 'say') {
        if (!body) return await send(card('Say', `${DOT} \`${PREFIX}say <message>\``));
        await msg.channel.send({ content: body, allowedMentions: safe });
      } else {
        const [title, description, image] = body.split('|').map((p) => p.trim());
        if (!title) return await send(card('Embed', `${DOT} \`${PREFIX}embed Title | Text | image link\``));
        const embed = new EmbedBuilder().setColor(0x2b2d31).setTimestamp();
        if (description) embed.setTitle(title.slice(0, 256)).setDescription(description);
        else embed.setDescription(title);
        if (/^https?:\/\/\S+$/.test(image || '')) embed.setImage(image);
        await msg.channel.send({ embeds: [embed], allowedMentions: safe });
      }
      await msg.delete().catch(() => {});
    }
    else if (cmd === 'support') await send(card('Support', `${DOT} ${SUPPORT}`));
  } catch (err) {
    console.error(err);
  }
});

client.on(Events.InteractionCreate, async (i) => {
  if (!i.isStringSelectMenu() || !i.customId.startsWith('help:')) return;
  const [, key, ownerId] = i.customId.split(':');
  const cat = CATEGORIES[key];
  if (!cat) return;
  try {
    if (i.user.id !== ownerId) {
      const note = card('Help', `Use \`${PREFIX}help\` to open your own menu.`);
      return await i.reply({ ...note, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
    }
    // redraw so the menu shows its category name again
    await i.update(buildHelp(i.guild, ownerId, i.message.createdTimestamp));
    const n = Number(i.values[0]);
    const body = key === 'bot'
      ? points([`\`${cat.commands[n]}\` - ${Object.values(BOT_COMMANDS)[n]}`])
      : key === 'find'
        ? points([`\`${PREFIX}find <product>\` - Search VIP & Silver dealers`])
        : key === 'report'
        ? points([`\`${PREFIX}report\` - Report a scammer`])
        : key === 'ticket'
        ? points([`\`${PREFIX}ticket\` - Help ticket info`, `\`${PREFIX}panel\` - Resend all panels (admin)`])
        : key === 'slot'
        ? points([`\`${PREFIX}slot\` - Slot ticket info`, `\`${PREFIX}slot add <vip|silver> <30d> @user\` - Add a slot`])
        : key === 'security'
        ? points([`\`${PREFIX}antinuke on|off|status\` - Server protection (owner)`, `\`${PREFIX}automod on|off|status\` - Auto moderation`])
        : `${DOT} Coming soon`;
    await i.followUp({ ...card(cat.name, body), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
  } catch (err) {
    console.error(err);
  }
});

// ---------- REPORT ----------
const REPORT_CHANNEL = '1586347939654275113';
const FACEPALM = { id: '1582370289000517854', name: 'chibi_yuki_facepalm' };
const RED = 0xed4245;

function reportModal() {
  return new ModalBuilder().setCustomId('report:form').setTitle('Report a Scammer')
    .addLabelComponents(
      input('Violator Name', 'violator'),
      input('Scammer Discord Username', 'username'),
      input('Scammed Of', 'thing'),
      input('About Scam', 'about', TextInputStyle.Paragraph, 1000),
      new LabelBuilder().setLabel('Upload Proof Image')
        .setFileUploadComponent(new FileUploadBuilder().setCustomId('proof').setMaxValues(5).setRequired(true))
    );
}

async function sendReportPanel(msg) {
  const embed = new EmbedBuilder().setColor(RED).setTitle('Report a Scammer')
    .setDescription('Got scammed? Click the button below and fill the form.\nAttach clear proof of the deal.');
  const button = new ButtonBuilder().setCustomId('report:open').setLabel('Report').setStyle(ButtonStyle.Danger);
  const payload = () => ({
    embeds: [embed], components: [new ActionRowBuilder().addComponents(button)],
    allowedMentions: { repliedUser: false }
  });
  try {
    button.setEmoji(FACEPALM);
    await msg.reply(payload());
  } catch (err) {
    console.error('Report emoji not usable:', err.message);
    delete button.data.emoji;
    await msg.reply(payload());
  }
}

const input = (label, id, style = TextInputStyle.Short, max = 100) => new LabelBuilder().setLabel(label)
  .setTextInputComponent(new TextInputBuilder().setCustomId(id).setStyle(style).setMaxLength(max).setRequired(true));

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (i.isButton() && i.customId === 'report:open') {
      return await i.showModal(reportModal());
    }
    if (!i.isModalSubmit() || i.customId !== 'report:form') return;

    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const channel = await client.channels.fetch(REPORT_CHANNEL);
    const files = [...i.fields.getUploadedFiles('proof').values()].map((f, n) => ({
      attachment: f.url, name: `proof${n + 1}${(f.name.match(/\.\w+$/) || [''])[0].toLowerCase()}`,
      image: f.contentType?.startsWith('image/')
    }));
    const get = (id) => i.fields.getTextInputValue(id);
    const embed = new EmbedBuilder().setColor(RED).setTitle('New Scam Report')
      .addFields(
        { name: 'Violator Name', value: get('violator') },
        { name: 'Scammer Discord Username', value: get('username') },
        { name: 'Scammed Of', value: get('thing') },
        { name: 'About Scam', value: get('about') },
        { name: 'Reported By', value: `${i.user} (${i.user.tag} | ${i.user.id})` }
      ).setTimestamp();
    const first = files.find((f) => f.image);
    if (first) embed.setImage(`attachment://${first.name}`);
    await channel.send({
      embeds: [embed], files: files.map(({ attachment, name }) => ({ attachment, name })),
      components: [provedRow()],
      allowedMentions: { parse: [] }
    });
    await i.editReply('Your report has been sent.');
  } catch (err) {
    console.error(err);
    if (i.deferred) await i.editReply('Report could not be sent. Please contact staff.').catch(() => {});
  }
});

// ---------- PROVED SCAMMER ----------
const SCAMMER_CHANNEL = '1585703741095546990';
const DB = path.join(__dirname, 'scammers.json');
const proving = new Set();

const provedRow = (done) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('report:proved').setLabel(done ? `Proved Scammer ${done}` : 'Proved Scammer')
    .setStyle(ButtonStyle.Success).setDisabled(Boolean(done)));

const loadDb = () => (db.has(DB) ? JSON.parse(db.read(DB)) : { count: 0, reports: {} });
const field = (msg, name) => msg.embeds[0]?.fields.find((f) => f.name === name)?.value || 'Unknown';

async function findUserId(guild, typed) {
  const id = typed.match(/\d{17,20}/)?.[0];
  if (id) return id;
  const name = typed.trim().replace(/^@/, '').toLowerCase();
  const found = await guild.members.search({ query: name, limit: 10 }).catch(() => null);
  return found?.find((m) => m.user.username.toLowerCase() === name)?.id;
}

async function postScammer(content) {
  const channel = await client.channels.fetch(SCAMMER_CHANNEL);
  const name = `${client.user.username} Report`.slice(0, 80);
  const hooks = await channel.fetchWebhooks();
  const hook = hooks.find((h) => h.owner?.id === client.user.id && h.token)
    || await channel.createWebhook({ name });
  await hook.send({ content, username: name, avatarURL: client.user.displayAvatarURL(), allowedMentions: { parse: [] } });
}

async function prove(i, userId) {
  const report = i.message;
  if (proving.has(report.id)) return i.editReply('Already being processed.');
  proving.add(report.id);
  try {
    const saved = loadDb();
    if (saved.reports[report.id]) return i.editReply(`Already proved as ${saved.reports[report.id]}.`);
    const number = `#${String(saved.count + 1).padStart(4, '0')}`;
    const username = field(report, 'Scammer Discord Username');
    await postScammer(`${number} ${escapeMarkdown(username)} ${userId} (${escapeMarkdown(field(report, 'Scammed Of'))})`);
    const latest = loadDb();
    latest.count = Math.max(latest.count, saved.count + 1);
    latest.reports[report.id] = number;
    db.write(DB, JSON.stringify(latest, null, 2));
    await report.edit({ components: [provedRow(number)] });
    await i.editReply(`Posted as ${number}.`);
  } finally {
    proving.delete(report.id);
  }
}

client.on(Events.InteractionCreate, async (i) => {
  const click = i.isButton() && i.customId === 'report:proved';
  const submit = i.isModalSubmit() && i.customId === 'proved:id';
  if (!click && !submit) return;
  try {
    if (!i.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      return await i.reply({ content: 'Only staff can use this.', flags: MessageFlags.Ephemeral });
    }
    let userId;
    if (click) {
      userId = await findUserId(i.guild, field(i.message, 'Scammer Discord Username'));
      if (!userId) {
        // not found in this server, so ask for the ID
        return await i.showModal(new ModalBuilder().setCustomId('proved:id').setTitle('Scammer User ID')
          .addLabelComponents(input('Scammer User ID', 'userid', TextInputStyle.Short, 20)));
      }
    } else {
      userId = i.fields.getTextInputValue('userid').trim();
      if (!/^\d{17,20}$/.test(userId)) {
        return await i.reply({ content: 'That is not a valid user ID.', flags: MessageFlags.Ephemeral });
      }
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    await prove(i, userId);
  } catch (err) {
    console.error(err);
    if (i.deferred) await i.editReply('Failed. Check bot permissions (Manage Webhooks).').catch(() => {});
  }
});

// ---------- TICKETS ----------
const PANEL_CHANNEL = '1585703721550225468';
const TICKETS = {
  slot:    { label: 'Slot Purchase', desc: 'Buy or renew a slot', category: '1587070594128814163',
             roles: ['1585703458957303829', '1585703317089030164', '1585703161954435184'] },
  support: { label: 'Support', desc: 'Open a support ticket', category: '1587070720276562111',
             roles: ['1585703367483850762', '1585703161954435184', '1585703298067996792'] },
  report:  { label: 'Report', desc: 'Report a scammer' }
};
const opening = new Set();

const ticketMenu = () => new ActionRowBuilder().addComponents(
  new StringSelectMenuBuilder().setCustomId('ticket:menu').setPlaceholder('Choose a ticket type')
    .addOptions(Object.entries(TICKETS).map(([value, t]) => ({ value, label: t.label, description: t.desc }))));

function ticketPanel(guild) {
  const icon = guild.iconURL({ size: 256 });
  const embed = new EmbedBuilder().setColor(0x010101).setTitle('Ticket Panel')
    .setDescription('Open the correct ticket using the panel below.')
    .addFields(
      { name: 'Slot Purchase', value: 'Create a ticket to purchase or renew your slot.\nRead the slot prices and rules before proceeding.' },
      { name: 'Report', value: 'Report a slot owner if you were scammed.\nProvide a proper explanation and valid proof.' },
      { name: 'Support', value: 'Ask questions or get help from the support team.' })
    .setFooter({ text: 'APEX VAULT™', iconURL: icon || undefined });
  if (icon) embed.setThumbnail(icon);
  return { embeds: [embed], components: [ticketMenu()] };
}

async function openTicket(i, type) {
  const guild = i.guild;
  const target = await guild.channels.fetch(TICKETS[type].category);
  const parent = target.type === ChannelType.GuildCategory ? target.id : target.parentId;
  const topic = `ticket:${type}:${i.user.id}`;
  const open = guild.channels.cache.find((c) => c.topic === topic);
  if (open) return i.editReply(`You already have a ticket: ${open}`);

  const see = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles];
  const staff = guild.roles.cache.filter((r) => !r.managed && r.id !== guild.id &&
    r.permissions.has(PermissionFlagsBits.ManageMessages));
  const roles = TICKETS[type].roles.filter((id) => guild.roles.cache.has(id));
  const access = new Set([...staff.map((r) => r.id), ...roles]);
  const channel = await guild.channels.create({
    name: `${type}-${i.user.username}`.slice(0, 90),
    type: ChannelType.GuildText,
    parent,
    topic,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: i.user.id, allow: see },
      { id: client.user.id, allow: [...see, PermissionFlagsBits.ManageChannels] },
      ...[...access].map((id) => ({ id, allow: see }))
    ]
  });
  const close = new ButtonBuilder().setCustomId('ticket:close').setLabel('Close').setStyle(ButtonStyle.Danger);
  await channel.send({
    content: `${i.user} | ${roles.map((id) => `<@&${id}>`).join(' ')}`,
    embeds: [new EmbedBuilder().setColor(0x010101).setTitle(`${TICKETS[type].label} Ticket`)
      .setDescription('Explain what you need. Staff will reply soon.')],
    components: [new ActionRowBuilder().addComponents(close)],
    allowedMentions: { users: [i.user.id], roles }
  });
  await i.editReply(`Ticket created: ${channel}`);
}

client.on(Events.InteractionCreate, async (i) => {
  if (!i.customId?.startsWith('ticket:')) return;
  try {
    if (i.isStringSelectMenu()) {
      const type = i.values[0];
      const reset = () => i.message.edit({ components: [ticketMenu()] }).catch(() => {});
      if (type === 'report') {
        await i.showModal(reportModal());
        return await reset();
      }
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      await reset();
      if (opening.has(i.user.id)) return await i.editReply('Please wait, your ticket is being created.');
      opening.add(i.user.id);
      try { await openTicket(i, type); } finally { opening.delete(i.user.id); }
      return;
    }
    if (!i.channel.topic?.startsWith('ticket:')) return;
    const owner = i.channel.topic.split(':')[2];
    const type = i.channel.topic.split(':')[1];
    if (i.user.id !== owner && !i.memberPermissions.has(PermissionFlagsBits.ManageMessages)
      && !i.member.roles.cache.hasAny(...(type === 'purchase' ? BUY_ROLES : type === 'mm' ? MM_ROLES : TICKETS[type]?.roles || []))) {
      return await i.reply({ content: 'You cannot close this ticket.', flags: MessageFlags.Ephemeral });
    }
    if (i.customId === 'ticket:close') {
      const yes = new ButtonBuilder().setCustomId('ticket:confirm').setLabel('Confirm close').setStyle(ButtonStyle.Danger);
      return await i.reply({ content: 'Close and delete this ticket?',
        components: [new ActionRowBuilder().addComponents(yes)], flags: MessageFlags.Ephemeral });
    }
    if (i.customId === 'ticket:confirm') {
      await i.update({ content: 'Saving transcript, then closing...', components: [] });
      const channel = i.channel;
      if (closing.has(channel.id)) return;
      closing.add(channel.id);
      try {
        await sendTranscript(channel, i.user);
        setTimeout(() => channel.delete().catch(console.error), 5000);
      } catch (err) {
        console.error('Transcript:', err);
        await i.followUp({ content: 'Transcript failed, so the ticket was not deleted. Check bot permissions in the transcript channel.', flags: MessageFlags.Ephemeral });
      } finally {
        closing.delete(channel.id);
      }
    }
  } catch (err) {
    console.error(err);
    if (i.deferred) await i.editReply('Could not open ticket. Bot needs Manage Channels.').catch(() => {});
  }
});

// ---------- PURCHASE ----------
const BUY_PANEL_CHANNEL = '1586688683820580986';
const BUY_CATEGORY = '1587071142391455754';
const BUY_DB = path.join(__dirname, 'tickets.json');
const buying = new Set();
const BUY_ROLES = ['1585703425977483458', '1585703404901241024'];

function buyPanel(guild) {
  const icon = guild.iconURL({ size: 256 });
  const embed = new EmbedBuilder().setColor(0x010101).setTitle('Purchase Panel')
    .setDescription('Open a purchase ticket when you are ready to buy a product or service. A seller will assist you as soon as possible.')
    .addFields(
      { name: 'Before Opening', value: 'Prepare the product name, budget, payment method, and any special requirements.' },
      { name: 'Deal Safety', value: 'Use a trusted middleman and keep all proof inside the ticket.' },
      { name: 'Response Time', value: 'Open one ticket and wait patiently for a response.' })
    .setFooter({ text: 'APEX VAULT™', iconURL: icon || undefined });
  if (icon) embed.setThumbnail(icon);
  const button = new ButtonBuilder().setCustomId('buy:open').setLabel('Create Ticket').setStyle(ButtonStyle.Secondary);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] };
}

async function openPurchase(i) {
  const guild = i.guild;
  const get = (id) => i.fields.getTextInputValue(id).trim();
  const topic = `ticket:purchase:${i.user.id}`;
  const open = guild.channels.cache.find((c) => c.topic === topic);
  if (open) return i.editReply(`You already have a ticket: ${open}`);

  const target = await guild.channels.fetch(BUY_CATEGORY);
  const parent = target.type === ChannelType.GuildCategory ? target.id : target.parentId;
  const see = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles];
  const staff = guild.roles.cache.filter((r) => !r.managed && r.id !== guild.id &&
    r.permissions.has(PermissionFlagsBits.ManageMessages));

  const roles = BUY_ROLES.filter((id) => guild.roles.cache.has(id));
  const access = new Set([...staff.map((r) => r.id), ...roles]);

  const saved = db.has(BUY_DB) ? JSON.parse(db.read(BUY_DB)) : { count: 0 };
  saved.count += 1;
  db.write(BUY_DB, JSON.stringify(saved));
  const number = String(saved.count).padStart(4, '0');

  const channel = await guild.channels.create({
    name: `${number}-${get('product').slice(0, 40)}-${i.user.username}`.slice(0, 95),
    type: ChannelType.GuildText,
    parent,
    topic,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: i.user.id, allow: see },
      { id: client.user.id, allow: [...see, PermissionFlagsBits.ManageChannels] },
      ...[...access].map((id) => ({ id, allow: see }))
    ]
  });
  const embed = new EmbedBuilder().setColor(0x010101).setTitle(`Purchase Ticket #${number}`)
    .addFields(
      { name: 'Product', value: get('product') },
      { name: 'Budget', value: get('budget') },
      { name: 'Payment Method', value: get('payment') },
      { name: 'Special Requirements', value: get('notes') || 'None' });
  const close = new ButtonBuilder().setCustomId('ticket:close').setLabel('Close').setStyle(ButtonStyle.Danger);
  await channel.send({
    content: `${i.user} | ${roles.map((id) => `<@&${id}>`).join(' ')}`, embeds: [embed],
    components: [new ActionRowBuilder().addComponents(close)],
    allowedMentions: { users: [i.user.id], roles }
  });
  await i.editReply(`Ticket created: ${channel}`);
}

client.on(Events.InteractionCreate, async (i) => {
  const click = i.isButton() && i.customId === 'buy:open';
  const submit = i.isModalSubmit() && i.customId === 'buy:form';
  if (!click && !submit) return;
  try {
    if (click) {
      const notes = new LabelBuilder().setLabel('Special Requirements')
        .setTextInputComponent(new TextInputBuilder().setCustomId('notes')
          .setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(false));
      return await i.showModal(new ModalBuilder().setCustomId('buy:form').setTitle('Purchase Ticket')
        .addLabelComponents(
          input('What do you want to buy?', 'product'),
          input('Budget', 'budget'),
          input('Payment Method', 'payment'),
          notes));
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    if (buying.has(i.user.id)) return await i.editReply('Please wait, your ticket is being created.');
    buying.add(i.user.id);
    try { await openPurchase(i); } finally { buying.delete(i.user.id); }
  } catch (err) {
    console.error(err);
    if (i.deferred) await i.editReply('Could not open ticket. Bot needs Manage Channels.').catch(() => {});
  }
});

// ---------- MM APPLY ----------
const MM_PANEL_CHANNEL = '1585703698829414521';
const MM_CATEGORY = '1587070802094719138';
const MM_ROLES = ['1585703161954435184'];
const applying = new Set();

function mmPanel(guild) {
  const icon = guild.iconURL({ size: 256 });
  const embed = new EmbedBuilder().setColor(0x010101).setTitle('Middleman Application')
    .setDescription('Want to become a trusted middleman at APEX VAULT™? Apply below and our team will review your application.')
    .addFields(
      { name: 'Requirements', value: 'Be active, honest and have a clean record with proof of past deals or vouches.' },
      { name: 'Responsibilities', value: 'Handle deals fairly, keep all proof inside the ticket and never ask for extra or hidden charges.' },
      { name: 'Important', value: 'False information or fake vouches will lead to rejection. Applying does not guarantee the role.' })
    .setFooter({ text: 'APEX VAULT™', iconURL: icon || undefined });
  if (icon) embed.setThumbnail(icon);
  const button = new ButtonBuilder().setCustomId('mm:open').setLabel('Apply MM').setStyle(ButtonStyle.Primary);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] };
}

async function openMm(i) {
  const guild = i.guild;
  const get = (id) => i.fields.getTextInputValue(id).trim();
  const topic = `ticket:mm:${i.user.id}`;
  const open = guild.channels.cache.find((c) => c.topic === topic);
  if (open) return i.editReply(`You already have an application: ${open}`);

  const target = await guild.channels.fetch(MM_CATEGORY);
  const parent = target.type === ChannelType.GuildCategory ? target.id : target.parentId;
  const see = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles];
  const roles = MM_ROLES.filter((id) => guild.roles.cache.has(id));
  const staff = guild.roles.cache.filter((r) => !r.managed && r.id !== guild.id &&
    r.permissions.has(PermissionFlagsBits.ManageMessages));
  const access = new Set([...staff.map((r) => r.id), ...roles]);

  const channel = await guild.channels.create({
    name: `mm-${i.user.username}`.slice(0, 90),
    type: ChannelType.GuildText,
    parent,
    topic,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: i.user.id, allow: see },
      { id: client.user.id, allow: [...see, PermissionFlagsBits.ManageChannels] },
      ...[...access].map((id) => ({ id, allow: see }))
    ]
  });
  const embed = new EmbedBuilder().setColor(0x010101).setTitle('MM Application')
    .addFields(
      { name: 'Experience', value: get('experience') },
      { name: 'Vouches / Proof', value: get('vouches') },
      { name: 'Max Deal Amount', value: get('limit') },
      { name: 'Active Hours', value: get('hours') },
      { name: 'Why should we pick you?', value: get('why') });
  const close = new ButtonBuilder().setCustomId('ticket:close').setLabel('Close').setStyle(ButtonStyle.Danger);
  await channel.send({
    content: `${i.user} | ${roles.map((id) => `<@&${id}>`).join(' ')}`,
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(close)],
    allowedMentions: { users: [i.user.id], roles }
  });
  await i.editReply(`Application created: ${channel}`);
}

client.on(Events.InteractionCreate, async (i) => {
  const click = i.isButton() && i.customId === 'mm:open';
  const submit = i.isModalSubmit() && i.customId === 'mm:form';
  if (!click && !submit) return;
  try {
    if (click) {
      return await i.showModal(new ModalBuilder().setCustomId('mm:form').setTitle('MM Application')
        .addLabelComponents(
          input('Your MM experience', 'experience', TextInputStyle.Paragraph, 1000),
          input('Vouches / proof (links)', 'vouches', TextInputStyle.Paragraph, 1000),
          input('Max deal amount you can handle', 'limit'),
          input('Active hours', 'hours'),
          input('Why should we pick you?', 'why', TextInputStyle.Paragraph, 1000)));
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    if (applying.has(i.user.id)) return await i.editReply('Please wait, your application is being created.');
    applying.add(i.user.id);
    try { await openMm(i); } finally { applying.delete(i.user.id); }
  } catch (err) {
    console.error(err);
    if (i.deferred) await i.editReply('Could not open application. Bot needs Manage Channels.').catch(() => {});
  }
});

// ---------- STAFF APPLY ----------
const STAFF_PANEL_CHANNEL = '1585703707499036722';
const STAFF_CATEGORY = '1587070976791806126';
const applyingStaff = new Set();

function staffPanel(guild) {
  const icon = guild.iconURL({ size: 256 });
  const embed = new EmbedBuilder().setColor(0x010101).setTitle('Staff Application')
    .setDescription('Want to help run APEX VAULT™? Apply below and our team will review your application.')
    .addFields(
      { name: 'Requirements', value: 'Be active, mature, respectful and familiar with the server rules.' },
      { name: 'Responsibilities', value: 'Help members, handle tickets, keep the chat clean and report suspicious activity.' },
      { name: 'Important', value: 'Give honest answers. Asking staff to approve your application may get it rejected.' })
    .setFooter({ text: 'APEX VAULT™', iconURL: icon || undefined });
  if (icon) embed.setThumbnail(icon);
  const button = new ButtonBuilder().setCustomId('staff:open').setLabel('Apply Staff').setStyle(ButtonStyle.Secondary);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] };
}

async function openStaff(i) {
  const guild = i.guild;
  const get = (id) => i.fields.getTextInputValue(id).trim();
  const topic = `ticket:staff:${i.user.id}`;
  const open = guild.channels.cache.find((c) => c.topic === topic);
  if (open) return i.editReply(`You already have an application: ${open}`);

  const target = await guild.channels.fetch(STAFF_CATEGORY);
  const parent = target.type === ChannelType.GuildCategory ? target.id : target.parentId;
  const see = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles];
  const admins = guild.roles.cache.filter((r) => !r.managed && r.id !== guild.id &&
    r.permissions.has(PermissionFlagsBits.ManageGuild));

  const channel = await guild.channels.create({
    name: `staff-${i.user.username}`.slice(0, 90),
    type: ChannelType.GuildText,
    parent,
    topic,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: i.user.id, allow: see },
      { id: client.user.id, allow: [...see, PermissionFlagsBits.ManageChannels] },
      ...admins.map((r) => ({ id: r.id, allow: see }))
    ]
  });
  const embed = new EmbedBuilder().setColor(0x010101).setTitle('Staff Application')
    .addFields(
      { name: 'Age', value: get('age') },
      { name: 'Timezone & Active Hours', value: get('hours') },
      { name: 'Experience', value: get('experience') },
      { name: 'Why do you want to be staff?', value: get('why') },
      { name: 'How would you handle a scam complaint?', value: get('scam') });
  const close = new ButtonBuilder().setCustomId('ticket:close').setLabel('Close').setStyle(ButtonStyle.Danger);
  await channel.send({
    content: `${i.user}`, embeds: [embed],
    components: [new ActionRowBuilder().addComponents(close)],
    allowedMentions: { users: [i.user.id] }
  });
  await i.editReply(`Application created: ${channel}`);
}

client.on(Events.InteractionCreate, async (i) => {
  const click = i.isButton() && i.customId === 'staff:open';
  const submit = i.isModalSubmit() && i.customId === 'staff:form';
  if (!click && !submit) return;
  try {
    if (click) {
      return await i.showModal(new ModalBuilder().setCustomId('staff:form').setTitle('Staff Application')
        .addLabelComponents(
          input('Your age', 'age', TextInputStyle.Short, 3),
          input('Timezone and active hours', 'hours'),
          input('Staff experience', 'experience', TextInputStyle.Paragraph, 1000),
          input('Why do you want to be staff?', 'why', TextInputStyle.Paragraph, 1000),
          input('How would you handle a scam complaint?', 'scam', TextInputStyle.Paragraph, 1000)));
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    if (applyingStaff.has(i.user.id)) return await i.editReply('Please wait, your application is being created.');
    applyingStaff.add(i.user.id);
    try { await openStaff(i); } finally { applyingStaff.delete(i.user.id); }
  } catch (err) {
    console.error(err);
    if (i.deferred) await i.editReply('Could not open application. Bot needs Manage Channels.').catch(() => {});
  }
});

// ---------- PANEL SYNC ----------
const PANEL_VERSION = 2; // raise this to resend all panels on next start
const PANEL_DB = path.join(__dirname, 'panels.json');
const PANELS = {
  ticket: () => [PANEL_CHANNEL, ticketPanel],
  buy: () => [BUY_PANEL_CHANNEL, buyPanel],
  mm: () => [MM_PANEL_CHANNEL, mmPanel],
  staff: () => [STAFF_PANEL_CHANNEL, staffPanel]
};
let panelQueue = Promise.resolve();

// fresh = delete the old panel and send again, otherwise edit it in place
async function syncPanel(key, fresh) {
  const [channelId, build] = PANELS[key]();
  const channel = await client.channels.fetch(channelId);
  const payload = build(channel.guild);
  const recent = await channel.messages.fetch({ limit: 50 });
  const old = [...recent.filter((m) => m.author.id === client.user.id &&
    m.embeds[0]?.title === payload.embeds[0].data.title).values()];
  const keep = fresh ? null : old.shift();
  if (keep) await keep.edit(payload);
  else await channel.send(payload);
  for (const m of old) await m.delete().catch(() => {});
}

function syncPanels(fresh, keys = Object.keys(PANELS)) {
  const run = panelQueue.then(async () => {
    let ok = true;
    for (const key of keys) {
      await syncPanel(key, fresh).catch((e) => { ok = false; console.error(`${key} panel:`, e.message); });
    }
    return ok;
  });
  panelQueue = run.catch(() => {});
  return run;
}

async function startPanels() {
  const saved = db.has(PANEL_DB) ? JSON.parse(db.read(PANEL_DB)).version : 0;
  if (await syncPanels(saved !== PANEL_VERSION)) {
    db.write(PANEL_DB, JSON.stringify({ version: PANEL_VERSION }));
  }
}

// set the status again after a reconnect
client.on(Events.ShardResume, () => client.user.setPresence(PRESENCE));

// new server logo -> update every panel
client.on(Events.GuildUpdate, (before, after) => {
  if (before.icon !== after.icon) syncPanels(false).catch(console.error);
});

// ---------- TRANSCRIPT ----------
const TRANSCRIPT_CHANNEL = '1586837501211836618';
const closing = new Set();

async function fetchAll(channel) {
  const all = [];
  let before;
  for (;;) {
    const batch = await channel.messages.fetch({ limit: 100, before });
    all.push(...batch.values());
    if (batch.size < 100) return all.reverse();
    before = batch.last().id;
  }
}

async function sendTranscript(channel, closedBy) {
  const ownerId = channel.topic.split(':')[2];
  const messages = await fetchAll(channel);
  const human = messages.filter((m) => !m.author.bot);
  const people = [...new Set(human.map((m) => m.author.id))];
  const lines = messages.map((m) => {
    const body = [messageText(m), ...m.attachments.map((a) => `[file: ${a.name}] ${a.url}`)].filter(Boolean).join('\n');
    return `[${m.createdAt.toISOString().replace('T', ' ').slice(0, 19)} UTC] ${m.author.tag} (${m.author.id}):\n${body}\n`;
  });
  const name = `ticket-${channel.name}.txt`.slice(0, 90);
  const data = Buffer.from(`Transcript of #${channel.name}\n\n${lines.join('\n')}`, 'utf8');
  const time = (ms) => `<t:${Math.floor(ms / 1000)}:F>`;
  const icon = channel.guild.iconURL({ size: 256 });
  const embed = new EmbedBuilder().setColor(0x010101).setTitle('Ticket Transcript')
    .setDescription('Ticket transcript and close details are attached below.')
    .addFields(
      { name: 'Opened By', value: `<@${ownerId}> (${ownerId})` },
      { name: 'Opened At', value: time(channel.createdTimestamp) },
      { name: 'Transcript Time', value: time(Date.now()) },
      { name: 'Closed / Deleted By', value: `${closedBy} (${closedBy.id})` },
      { name: 'Total Messages', value: `\`${messages.length}\` total\n\`${human.length}\` user` },
      { name: 'Participants', value: `\`${people.length}\` user(s)` },
      { name: 'User Participants', value: people.slice(0, 30).map((id) => `<@${id}>`).join('\n') || 'None' })
    .setFooter({ text: 'APEX VAULT™', iconURL: icon || undefined });
  if (icon) embed.setThumbnail(icon);
  const payload = () => ({ embeds: [embed], files: [{ attachment: data, name }], allowedMentions: { parse: [] } });

  const log = await client.channels.fetch(TRANSCRIPT_CHANNEL);
  await log.send(payload());
  const owner = await client.users.fetch(ownerId).catch(() => null);
  await owner?.send(payload()).catch((e) => console.error('Transcript DM:', e.message));
}

// ---------- PING LIMIT ----------
const PING_DB = path.join(__dirname, 'pings.json');
const removed = new Set();

client.on(Events.MessageCreate, async (msg) => {
  const [kind, ownerId, tierKey] = msg.channel.topic?.split(':') || [];
  if (kind !== 'slot' || msg.author.id !== ownerId || removed.has(msg.channel.id)) return;
  const here = (msg.content.match(/@here/g) || []).length;
  const everyone = (msg.content.match(/@everyone/g) || []).length;
  const tier = SLOT_TIERS[tierKey];
  if (!tier || (!here && !everyone)) return;
  try {
    const saved = db.has(PING_DB) ? JSON.parse(db.read(PING_DB)) : {};
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // resets 12 AM IST
    const used = saved[msg.channel.id]?.day === day ? saved[msg.channel.id] : { day, here: 0, everyone: 0 };
    used.here += here;
    used.everyone += everyone;
    saved[msg.channel.id] = used;
    db.write(PING_DB, JSON.stringify(saved));

    const count = `@here ${used.here}/${tier.here} | @everyone ${used.everyone}/${tier.everyone}`;
    if (used.here <= tier.here && used.everyone <= tier.everyone) {
      return await msg.reply({ content: `**Pings today:** ${count}`, allowedMentions: { parse: [], repliedUser: false } });
    }
    removed.add(msg.channel.id);
    const notice = `**${tier.label} slot #${msg.channel.name} removed: ping limit crossed.** Owner: <@${ownerId}> | ${count}`;
    await msg.channel.send({ content: notice, allowedMentions: { parse: [] } });
    const log = await client.channels.fetch(TRANSCRIPT_CHANNEL).catch(() => null);
    await log?.send({ content: notice, allowedMentions: { parse: [] } }).catch(() => {});
    await msg.author.send(notice).catch(() => {});
    setTimeout(() => msg.channel.delete().catch(console.error), 5000);
  } catch (err) {
    console.error(err);
  }
});

// let existing slot owners ping
client.once(Events.ClientReady, () => {
  for (const c of client.channels.cache.values()) {
    if (c.topic?.startsWith('slot:') && Number(c.topic.split(':')[3]) > Date.now()) {
      c.permissionOverwrites.edit(c.topic.split(':')[1], { MentionEveryone: true }, { type: 1 })
        .catch((e) => console.error('Ping permission:', c.name, e.message));
    }
  }
});

// ---------- SLOT ROLE ----------
const OWNER_ROLE = '1585703425977483458';
const ROLE_DB = path.join(__dirname, 'slotroles.json');
let syncingRoles = false;

const hasActiveSlot = (guild, userId, skipId) => guild.channels.cache.some((c) => {
  const [kind, owner, , end] = c.topic?.split(':') || [];
  return c.id !== skipId && kind === 'slot' && owner === userId && Number(end) > Date.now();
});

async function removeSlotRole(channel, userId) {
  if (hasActiveSlot(channel.guild, userId, channel.id)) return;
  await channel.guild.members.removeRole({ user: userId, role: OWNER_ROLE });
}

// gives the role for running slots, removes it when a slot has ended
async function syncSlotRoles() {
  if (syncingRoles) return;
  syncingRoles = true;
  try {
    const saved = db.has(ROLE_DB) ? JSON.parse(db.read(ROLE_DB)) : {};
    for (const channel of client.channels.cache.values()) {
      const [kind, ownerId, , end] = channel.topic?.split(':') || [];
      if (kind !== 'slot') continue;
      const state = Number(end) > Date.now() ? 'active' : 'ended';
      if (saved[channel.id] === state) continue;
      try {
        if (state === 'active') {
          await channel.guild.members.addRole({ user: ownerId, role: OWNER_ROLE });
        } else {
          await channel.permissionOverwrites.edit(ownerId, { SendMessages: false, MentionEveryone: false }, { type: 1 });
          await removeSlotRole(channel, ownerId);
          await channel.send({ content: '**This slot has ended.**' });
        }
        saved[channel.id] = state;
        db.write(ROLE_DB, JSON.stringify(saved));
      } catch (e) { console.error('Slot role:', channel.name, e.message); }
    }
  } finally {
    syncingRoles = false;
  }
}

client.once(Events.ClientReady, () => {
  syncSlotRoles().catch(console.error);
  setInterval(() => syncSlotRoles().catch(console.error), 60 * 1000);
});

// slot removed (ping limit or deleted by hand)
client.on(Events.ChannelDelete, (channel) => {
  const [kind, ownerId] = channel.topic?.split(':') || [];
  if (kind === 'slot') removeSlotRole(channel, ownerId).catch((e) => console.error('Slot role:', e.message));
});

require('./security')(client, PREFIX);

client.login(process.env.TOKEN);
