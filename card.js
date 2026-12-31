// Draws the slot card on the APEX VAULT templates in ./assets
const path = require('path');
const asset = (f) => path.join(__dirname, 'assets', f);
const OUT_W = 960, OUT_H = 540, SCALE = 960 / 1672, TILT = -3.9 * Math.PI / 180;

module.exports = (canvas, gifenc) => {
  canvas.GlobalFonts.registerFromPath(asset('Poppins-Bold.ttf'), 'Apex');
  const bases = {};

  return async ({ user, vip, start, end, days, pings }) => {
    const key = vip ? 'vip' : 'silver';
    bases[key] ||= await canvas.loadImage(asset(`${key}.png`));
    const base = bases[key];
    const avatar = await canvas.loadImage(user.displayAvatarURL({ extension: 'png', size: 512 }));
    const c = canvas.createCanvas(OUT_W, OUT_H);
    const g = c.getContext('2d');
    const gold = '#f2cd80', soft = vip ? '#dba3a8' : '#c5a9ea';

    const shape = (points) => { g.beginPath(); points.forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); };
    const text = (value, x, y, size, max, color, { tilt = false, align = 'left' } = {}) => {
      g.save();
      g.translate(x, y); if (tilt) g.rotate(TILT);
      g.font = `${size}px Apex`;
      while (size > 14 && g.measureText(value).width > max) g.font = `${--size}px Apex`;
      g.textAlign = align; g.fillStyle = color; g.fillText(value, 0, 0);
      g.restore();
    };
    const restore = (x, y, w, h) => g.drawImage(base, x, y, w, h, x, y, w, h);

    const draw = (t) => {
      g.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      g.drawImage(base, 0, 0);

      // profile picture inside the badge
      g.save();
      shape([[108, 196], [524, 168], [542, 528], [136, 556]]); g.clip();
      g.translate(325, 362); g.rotate(TILT); g.drawImage(avatar, -222, -222, 444, 444);
      const fade = g.createLinearGradient(0, 40, 0, 190);
      fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(0.6, 'rgba(0,0,0,0.88)');
      g.fillStyle = fade; g.fillRect(-240, 40, 480, 190);
      g.restore();
      restore(120, 212, 52, 48); restore(378, 190, 136, 38);

      text('SLOT OWNER', 151, 482, 18, 200, gold, { tilt: true });
      text(user.username, 155, 524, 36, 370, '#fff', { tilt: true });
      text(user.id, 167, 690, 32, 370, gold, { tilt: true });
      text(start, 172, 774, 21, 170, '#fff', { tilt: true });
      text(end, 379, 759, 21, 170, '#fff', { tilt: true });

      const shine = g.createLinearGradient(668, 0, 1500, 0);
      shine.addColorStop(0, '#fff');
      shine.addColorStop(0.2 + t * 0.6, '#fff6de');
      shine.addColorStop(1, gold);
      text(user.username, 668, 376, 108, 830, shine);
      text(`@${user.username}`, 662, 440, 30, 700, soft);
      text(String(days), 813, 692, 66, 240, gold, { align: 'center' });
      text(start, 1108, 616, 40, 480, '#fff');
      text(end, 1108, 752, 40, 480, '#fff');

      // moving shine on the pings bar
      g.save();
      shape([[146, 802], [571, 772], [575, 825], [150, 856]]); g.clip();
      g.fillStyle = 'rgba(255,255,255,0.35)';
      const bx = 60 + t * 620;
      shape([[bx, 760], [bx + 55, 760], [bx + 25, 870], [bx - 30, 870]]); g.fill();
      g.restore();
      text(pings, 362, 825, 28, 390, '#24120a', { tilt: true, align: 'center' });

      // light running around the days dial
      g.strokeStyle = '#fff3cf'; g.lineWidth = 6; g.lineCap = 'round';
      const a = t * Math.PI * 2;
      g.beginPath(); g.arc(814, 676, 158, a, a + 0.9); g.stroke();

      // twinkling sparks
      g.fillStyle = gold;
      [[603, 210], [845, 193], [733, 198], [894, 467], [1128, 452], [1266, 441], [1450, 708], [1630, 692], [14, 686]]
        .forEach(([x, y], n) => {
          const r = 3 + 9 * Math.abs(Math.sin(Math.PI * (t + n / 4)));
          shape([[x, y - r], [x + r * 0.45, y], [x, y + r], [x - r * 0.45, y]]); g.fill();
        });
    };

    if (!gifenc) {
      draw(0.5);
      return { attachment: c.toBuffer('image/png'), name: 'slot.png' };
    }
    const gif = gifenc.GIFEncoder();
    let palette;
    for (let f = 0; f < 20; f++) {
      draw(f / 20);
      const { data } = g.getImageData(0, 0, OUT_W, OUT_H);
      const first = !palette;
      if (first) palette = gifenc.quantize(data, 256);
      gif.writeFrame(gifenc.applyPalette(data, palette), OUT_W, OUT_H, first ? { palette, delay: 90 } : { delay: 90 });
      await new Promise((r) => setImmediate(r)); // keep the bot responsive
    }
    gif.finish();
    return { attachment: Buffer.from(gif.bytes()), name: 'slot.gif' };
  };
};
