/** National flags drawn from their published construction. Flags with a detailed coat of arms, script or animal are left out, because a rough copy would be wrong. */
type Pen = CanvasRenderingContext2D;
export interface Flag {
  id: string;
  name: string;
  /** What to write on a rocket, if not the name. */
  short?: string;
  /** Width and height in the units its drawing uses. */
  w: number;
  h: number;
  draw: (c: Pen) => void;
}
const TAU = Math.PI * 2;
const W = '#ffffff';

const box = (c: Pen, color: string, x: number, y: number, w: number, h: number) => {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
};
const disc = (c: Pen, color: string, x: number, y: number, r: number) => {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
};
const shape = (c: Pen, color: string, points: number[]) => {
  c.fillStyle = color;
  c.beginPath();
  for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.fill();
};
const line = (c: Pen, color: string, width: number, path: string) => {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke(new Path2D(path));
};
/** Star with its first point turned `turn` radians clockwise from straight up. */
export const star = (c: Pen, color: string, x: number, y: number, r: number, turn = 0, points = 5, inner = 0.382) => {
  const p: number[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = turn + (i * Math.PI) / points;
    const d = i % 2 ? r * inner : r;
    p.push(x + Math.sin(a) * d, y - Math.cos(a) * d);
  }
  shape(c, color, p);
};
/** Disc at x, y with a second disc cut out of it. */
export const crescent = (c: Pen, color: string, x: number, y: number, r: number, x2: number, y2: number, r2: number) => {
  c.save();
  c.beginPath();
  c.rect(x - 2 * r, y - 2 * r, 4 * r, 4 * r);
  c.arc(x2, y2, r2, 0, TAU);
  c.clip('evenodd');
  disc(c, color, x, y, r);
  c.restore();
};

const bands = (across: boolean) => (id: string, name: string, w: number, h: number, colors: string[], shares = colors.map(() => 1), extra?: (c: Pen) => void): Flag => ({
  id, name, w, h,
  draw: (c) => {
    const sum = shares.reduce((a, b) => a + b, 0);
    let at = 0;
    colors.forEach((color, i) => {
      const from = at / sum;
      at += shares[i];
      if (across) box(c, color, 0, from * h, w, h - from * h);
      else box(c, color, from * w, 0, w - from * w, h);
    });
    extra?.(c);
  },
});
const rows = bands(true);
const cols = bands(false);
/** Cross that is off centre, as in the north of Europe. Each layer is a colour and its width; `x`, `y` is the middle of the cross. */
const nordic = (id: string, name: string, w: number, h: number, ground: string, x: number, y: number, layers: Array<[string, number]>): Flag => ({
  id, name, w, h,
  draw: (c) => {
    box(c, ground, 0, 0, w, h);
    for (const [color, t] of layers) {
      box(c, color, x - t / 2, 0, t, h);
      box(c, color, 0, y - t / 2, w, t);
    }
  },
});
/** The British flag, 60 by 30. */
const union = (c: Pen) => {
  c.save();
  c.beginPath();
  c.rect(0, 0, 60, 30);
  c.clip();
  box(c, '#012169', 0, 0, 60, 30);
  line(c, W, 6, 'M0 0 60 30M60 0 0 30');
  c.save();
  c.clip(new Path2D('M30 15h30v15zv15h-30zh-30v-15zv-15h30z'));
  line(c, '#C8102E', 4, 'M0 0 60 30M60 0 0 30');
  c.restore();
  line(c, W, 10, 'M30 0v30M0 15h60');
  line(c, '#C8102E', 6, 'M30 0v30M0 15h60');
  c.restore();
};

const LIST: Flag[] = [
  { id: 'uz', name: 'Uzbekistan', w: 500, h: 250, draw: (c) => {
    box(c, '#1EB53A', 0, 0, 500, 250);
    box(c, '#0099B5', 0, 0, 500, 125);
    box(c, '#CE1126', 0, 82.5, 500, 85);
    box(c, W, 0, 85, 500, 80);
    crescent(c, W, 70, 42.5, 30, 80, 42.5, 30);
    [3, 4, 5].forEach((n, row) => { for (let i = 0; i < n; i++) star(c, W, 232 - i * 24, 18.5 + row * 24, 6); });
  } },
  { id: 'us', name: 'United States', short: 'USA', w: 247, h: 130, draw: (c) => {
    for (let i = 0; i < 13; i++) box(c, i % 2 ? W : '#B22234', 0, i * 10, 247, 10);
    box(c, '#3C3B6E', 0, 0, 98.8, 70);
    for (let r = 0; r < 9; r++) for (let k = 0; k < 6 - (r % 2); k++) star(c, W, 8.233 * (1 + (r % 2) + 2 * k), 7 * (r + 1), 4);
  } },
  { id: 'gb', name: 'United Kingdom', short: 'UK', w: 60, h: 30, draw: union },
  { id: 'au', name: 'Australia', w: 1200, h: 600, draw: (c) => {
    box(c, '#012169', 0, 0, 1200, 600);
    c.save();
    c.scale(10, 10);
    union(c);
    c.restore();
    star(c, W, 300, 450, 90, 0, 7, 4 / 9);
    for (const [x, y] of [[900, 500], [750, 262.5], [900, 100], [1033.3, 222.5]]) star(c, W, x, y, 42.9, 0, 7, 4 / 9);
    star(c, W, 960, 325, 25, 0, 5, 4 / 9);
  } },
  { id: 'ca', name: 'Canada', w: 9600, h: 4800, draw: (c) => {
    box(c, '#D52B1E', 0, 0, 9600, 4800);
    box(c, W, 2400, 0, 4800, 4800);
    c.fillStyle = '#D52B1E';
    c.fill(new Path2D('m4890 4430-45-863a95 95 0 0 1 111-98l859 151-116-320a65 65 0 0 1 20-73l941-762-212-99a65 65 0 0 1-34-79l186-572-542 115a65 65 0 0 1-73-38l-105-247-423 454a65 65 0 0 1-111-57l204-1052-327 189a65 65 0 0 1-91-27l-332-652-332 652a65 65 0 0 1-91 27l-327-189 204 1052a65 65 0 0 1-111 57l-423-454-105 247a65 65 0 0 1-73 38l-542-115 186 572a65 65 0 0 1-34 79l-212 99 941 762a65 65 0 0 1 20 73l-116 320 859-151a95 95 0 0 1 111 98l-45 863z'));
  } },
  { id: 'cn', name: 'China', w: 30, h: 20, draw: (c) => {
    box(c, '#EE1C25', 0, 0, 30, 20);
    star(c, '#FFFF00', 5, 5, 3);
    // Each small star points at the middle of the large one.
    for (const [x, y] of [[10, 2], [12, 4], [12, 7], [10, 9]]) star(c, '#FFFF00', x, y, 1, Math.atan2(5 - x, y - 5));
  } },
  { id: 'jp', name: 'Japan', w: 3, h: 2, draw: (c) => { box(c, W, 0, 0, 3, 2); disc(c, '#BC002D', 1.5, 1, 0.6); } },
  { id: 'kr', name: 'South Korea', w: 72, h: 48, draw: (c) => {
    box(c, W, 0, 0, 72, 48);
    c.translate(36, 24);
    const lean = Math.atan2(2, 3);
    c.save();
    c.rotate(lean);
    disc(c, '#0047A0', 0, 0, 12);
    c.fillStyle = '#CD2E3A';
    c.beginPath();
    c.arc(0, 0, 12, Math.PI, TAU);
    c.fill();
    disc(c, '#CD2E3A', -6, 0, 6);
    disc(c, '#0047A0', 6, 0, 6);
    c.restore();
    // Bars from the outside in; 0 is a broken one.
    for (const [turn, bars] of [[Math.PI + lean, [1, 1, 1]], [-lean, [0, 1, 0]], [Math.PI - lean, [1, 0, 1]], [lean, [0, 0, 0]]] as Array<[number, number[]]>) {
      c.save();
      c.rotate(turn);
      bars.forEach((whole, i) => {
        const x = 24 - i * 3;
        box(c, '#000000', x, -6, 2, 12);
        if (!whole) box(c, W, x - 0.1, -0.5, 2.2, 1);
      });
      c.restore();
    }
  } },
  rows('in', 'India', 90, 60, ['#FF671F', W, '#046A38'], undefined, (c) => {
    c.strokeStyle = '#06038D';
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(45, 30, 8.6, 0, TAU);
    c.stroke();
    c.lineWidth = 0.5;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      c.beginPath();
      c.moveTo(45, 30);
      c.lineTo(45 + Math.sin(a) * 8.4, 30 + Math.cos(a) * 8.4);
      c.stroke();
    }
    disc(c, '#06038D', 45, 30, 1.7);
  }),
  { id: 'tr', name: 'Turkey', w: 1.5, h: 1, draw: (c) => {
    box(c, '#E30A17', 0, 0, 1.5, 1);
    crescent(c, W, 0.5, 0.5, 0.25, 0.5625, 0.5, 0.2);
    star(c, W, 0.8208, 0.5, 0.125, -Math.PI / 2);
  } },
  rows('az', 'Azerbaijan', 1200, 600, ['#0092BC', '#E4002B', '#00AF66'], undefined, (c) => {
    crescent(c, W, 580, 300, 90, 600, 300, 75);
    star(c, W, 670, 300, 50, 0, 8, 0.6);
  }),
  { id: 'kg', name: 'Kyrgyzstan', w: 5, h: 3, draw: (c) => {
    box(c, '#E8112D', 0, 0, 5, 3);
    star(c, '#FFEF00', 2.5, 1.5, 0.9, 0, 40, 0.72);
    disc(c, '#E8112D', 2.5, 1.5, 0.56);
    disc(c, '#FFEF00', 2.5, 1.5, 0.51);
    // The crown of a yurt: two sets of three bent poles.
    c.save();
    c.beginPath();
    c.arc(2.5, 1.5, 0.51, 0, TAU);
    c.clip();
    c.translate(2.5, 1.5);
    for (const turn of [Math.PI / 4, -Math.PI / 4]) {
      c.save();
      c.rotate(turn);
      line(c, '#E8112D', 0.05, 'M-.6 -.12Q0 -.32 .6 -.12M-.6 0H.6M-.6 .12Q0 .32 .6 .12');
      c.restore();
    }
    c.restore();
  } },
  { id: 'pk', name: 'Pakistan', w: 1.5, h: 1, draw: (c) => {
    box(c, '#01411C', 0, 0, 1.5, 1);
    box(c, W, 0, 0, 0.375, 1);
    const [x, y, dx, dy] = [0.9375, 0.5, 0.7474, -0.6644];
    crescent(c, W, x, y, 0.3, x + dx * 0.1026, y + dy * 0.1026, 0.275);
    star(c, W, x + dx * 0.2, y + dy * 0.2, 0.1, Math.atan2(dx, -dy));
  } },
  { id: 'bd', name: 'Bangladesh', w: 10, h: 6, draw: (c) => { box(c, '#006A4E', 0, 0, 10, 6); disc(c, '#F42A41', 4.5, 3, 2); } },
  { id: 'vn', name: 'Vietnam', w: 30, h: 20, draw: (c) => { box(c, '#DA251D', 0, 0, 30, 20); star(c, '#FFFF00', 15, 10, 6); } },
  { id: 'dz', name: 'Algeria', w: 900, h: 600, draw: (c) => {
    box(c, W, 0, 0, 900, 600);
    box(c, '#006233', 0, 0, 450, 600);
    crescent(c, '#D21034', 450, 300, 150, 486.2, 300, 120);
    star(c, '#D21034', 510.7, 300, 75, Math.PI / 2);
  } },
  { id: 'tn', name: 'Tunisia', w: 1200, h: 800, draw: (c) => {
    box(c, '#E70013', 0, 0, 1200, 800);
    disc(c, W, 600, 400, 200);
    crescent(c, '#E70013', 600, 400, 150, 640, 400, 120);
    star(c, '#E70013', 645, 400, 88, -Math.PI / 2);
  } },
  { id: 'ma', name: 'Morocco', w: 90, h: 60, draw: (c) => {
    box(c, '#C1272D', 0, 0, 90, 60);
    c.strokeStyle = '#006233';
    c.lineWidth = 2.4;
    c.beginPath();
    for (let i = 0; i < 5; i++) c.lineTo(45 + Math.sin((i * 2 * TAU) / 5) * 14, 30.8 - Math.cos((i * 2 * TAU) / 5) * 14);
    c.closePath();
    c.stroke();
  } },
  { id: 'il', name: 'Israel', w: 220, h: 160, draw: (c) => {
    box(c, W, 0, 0, 220, 160);
    box(c, '#0038B8', 0, 15, 220, 25);
    box(c, '#0038B8', 0, 120, 220, 25);
    c.strokeStyle = '#0038B8';
    c.lineWidth = 5.5;
    for (const up of [1, -1]) {
      c.beginPath();
      for (let i = 0; i < 3; i++) c.lineTo(110 + Math.sin((i / 3) * TAU) * 28, 80 - up * Math.cos((i / 3) * TAU) * 28);
      c.closePath();
      c.stroke();
    }
  } },
  rows('ps', 'Palestine', 6, 3, ['#000000', W, '#009736'], undefined, (c) => shape(c, '#EE2A35', [0, 0, 2, 1.5, 0, 3])),
  rows('jo', 'Jordan', 1008, 504, ['#000000', W, '#007A3D'], undefined, (c) => { shape(c, '#CE1126', [0, 0, 504, 252, 0, 504]); star(c, W, 168, 252, 36, 0, 7, 0.45); }),
  rows('ae', 'United Arab Emirates', 12, 6, ['#00732F', W, '#000000'], undefined, (c) => box(c, '#FF0000', 0, 0, 3, 6)),
  rows('kw', 'Kuwait', 12, 6, ['#007A3D', W, '#CE1126'], undefined, (c) => shape(c, '#000000', [0, 0, 3, 2, 3, 4, 0, 6])),
  { id: 'gr', name: 'Greece', w: 27, h: 18, draw: (c) => {
    for (let i = 0; i < 9; i++) box(c, i % 2 ? W : '#0D5EAF', 0, i * 2, 27, 2);
    box(c, '#0D5EAF', 0, 0, 10, 10);
    box(c, W, 4, 0, 2, 10);
    box(c, W, 0, 4, 10, 2);
  } },
  { id: 'ge', name: 'Georgia', w: 300, h: 200, draw: (c) => {
    box(c, W, 0, 0, 300, 200);
    box(c, '#FF0000', 130, 0, 40, 200);
    box(c, '#FF0000', 0, 80, 300, 40);
    for (const x of [65, 235]) for (const y of [40, 160]) {
      for (let i = 0; i < 4; i++) {
        c.save();
        c.translate(x, y);
        c.rotate((i * Math.PI) / 2);
        shape(c, '#FF0000', [-4, 0, -9, -21, 9, -21, 4, 0]);
        c.restore();
      }
    }
  } },
  { id: 'ch', name: 'Switzerland', w: 32, h: 32, draw: (c) => { box(c, '#DA291C', 0, 0, 32, 32); box(c, W, 13, 6, 6, 20); box(c, W, 6, 13, 20, 6); } },
  { id: 'za', name: 'South Africa', w: 90, h: 60, draw: (c) => {
    box(c, '#E03C31', 0, 0, 90, 30);
    box(c, '#001489', 0, 30, 90, 30);
    line(c, W, 20, 'M90 30H45L0 0V60L45 30');
    c.save();
    c.clip(new Path2D('M0 0 45 30 0 60z'));
    shape(c, '#000000', [0, 0, 45, 30, 0, 60]);
    line(c, '#FFB81C', 20, 'M0 0 45 30 0 60');
    c.restore();
    line(c, '#007749', 12, 'M0 0 45 30H90M0 60 45 30');
  } },
  { id: 'cl', name: 'Chile', w: 3, h: 2, draw: (c) => { box(c, W, 0, 0, 3, 1); box(c, '#D52B1E', 0, 1, 3, 1); box(c, '#0039A6', 0, 0, 1, 1); star(c, W, 0.5, 0.5, 0.25); } },
  rows('cu', 'Cuba', 10, 5, ['#002A8F', W, '#002A8F', W, '#002A8F'], undefined, (c) => { shape(c, '#CF142B', [0, 0, 4.33, 2.5, 0, 5]); star(c, W, 1.443, 2.5, 0.833); }),
  { id: 'jm', name: 'Jamaica', w: 12, h: 6, draw: (c) => {
    box(c, '#009B3A', 0, 0, 12, 6);
    shape(c, '#000000', [0, 0, 6, 3, 0, 6]);
    shape(c, '#000000', [12, 0, 6, 3, 12, 6]);
    line(c, '#FED100', 1.2, 'M0 0 12 6M12 0 0 6');
  } },
  { id: 'eu', name: 'European Union', short: 'EUROPE', w: 27, h: 18, draw: (c) => {
    box(c, '#003399', 0, 0, 27, 18);
    for (let i = 0; i < 12; i++) star(c, '#FFCC00', 13.5 + Math.sin((i / 12) * TAU) * 6, 9 - Math.cos((i / 12) * TAU) * 6, 1);
  } },
  rows('cz', 'Czechia', 3, 2, [W, '#D7141A'], undefined, (c) => shape(c, '#11457E', [0, 0, 1.5, 1, 0, 2])),
  rows('la', 'Laos', 30, 20, ['#CE1126', '#002868', '#CE1126'], [1, 2, 1], (c) => disc(c, W, 15, 10, 4)),
  rows('mm', 'Myanmar', 30, 20, ['#FECB00', '#34B233', '#EA2839'], undefined, (c) => star(c, W, 15, 10.6, 7.2)),
  rows('gh', 'Ghana', 9, 6, ['#CF0921', '#FCD20F', '#006B3F'], undefined, (c) => star(c, '#000000', 4.5, 3, 1)),
  cols('sn', 'Senegal', 9, 6, ['#00853F', '#FDEF42', '#E31B23'], undefined, (c) => star(c, '#00853F', 4.5, 3, 1)),
  cols('cm', 'Cameroon', 9, 6, ['#007A5E', '#CE1126', '#FCD116'], undefined, (c) => star(c, '#FCD116', 4.5, 3, 1)),
  nordic('dk', 'Denmark', 37, 28, '#C8102E', 14, 14, [[W, 4]]),
  nordic('se', 'Sweden', 16, 10, '#006AA7', 6, 5, [['#FECC02', 2]]),
  nordic('no', 'Norway', 22, 16, '#BA0C2F', 8, 8, [[W, 4], ['#00205B', 2]]),
  nordic('fi', 'Finland', 18, 11, W, 6.5, 5.5, [['#003580', 3]]),
  nordic('is', 'Iceland', 25, 18, '#02529C', 9, 9, [[W, 4], ['#DC1E35', 2]]),
  cols('fr', 'France', 3, 2, ['#002654', W, '#ED2939']),
  cols('it', 'Italy', 3, 2, ['#009246', W, '#CE2B37']),
  cols('ie', 'Ireland', 2, 1, ['#169B62', W, '#FF883E']),
  cols('be', 'Belgium', 15, 13, ['#000000', '#FDDA24', '#EF3340']),
  cols('ro', 'Romania', 3, 2, ['#002B7F', '#FCD116', '#CE1126']),
  cols('ng', 'Nigeria', 2, 1, ['#008751', W, '#008751']),
  cols('ci', 'Ivory Coast', 3, 2, ['#FF8200', W, '#009A44']),
  cols('ml', 'Mali', 3, 2, ['#14B53A', '#FCD116', '#CE1126']),
  cols('gn', 'Guinea', 3, 2, ['#CE1126', '#FCD116', '#009460']),
  cols('pe', 'Peru', 3, 2, ['#D91023', W, '#D91023']),
  rows('de', 'Germany', 5, 3, ['#000000', '#DD0000', '#FFCE00']),
  rows('nl', 'Netherlands', 3, 2, ['#AE1C28', W, '#21468B']),
  rows('lu', 'Luxembourg', 5, 3, ['#EF3340', W, '#00A3E0']),
  rows('at', 'Austria', 3, 2, ['#C8102E', W, '#C8102E']),
  rows('es', 'Spain', 3, 2, ['#AA151B', '#F1BF00', '#AA151B'], [1, 2, 1]),
  rows('pl', 'Poland', 8, 5, [W, '#DC143C']),
  rows('ua', 'Ukraine', 3, 2, ['#0057B7', '#FFD700']),
  rows('ru', 'Russia', 3, 2, [W, '#0039A6', '#D52B1E']),
  rows('hu', 'Hungary', 2, 1, ['#CE2939', W, '#477050']),
  rows('bg', 'Bulgaria', 5, 3, [W, '#00966E', '#D62612']),
  rows('ee', 'Estonia', 11, 7, ['#0072CE', '#000000', W]),
  rows('lv', 'Latvia', 2, 1, ['#9E3039', W, '#9E3039'], [2, 1, 2]),
  rows('lt', 'Lithuania', 5, 3, ['#FDB913', '#006A44', '#C1272D']),
  rows('am', 'Armenia', 2, 1, ['#D90012', '#0033A0', '#F2A800']),
  rows('id', 'Indonesia', 3, 2, ['#CE1126', W]),
  rows('th', 'Thailand', 3, 2, ['#A51931', '#F4F5F8', '#2D2A4A', '#F4F5F8', '#A51931'], [1, 1, 2, 1, 1]),
  rows('ye', 'Yemen', 3, 2, ['#CE1126', W, '#000000']),
  rows('ar', 'Argentina', 14, 9, ['#74ACDF', W, '#74ACDF']),
  rows('bo', 'Bolivia', 22, 15, ['#D52B1E', '#F9E300', '#007934']),
  rows('co', 'Colombia', 3, 2, ['#FCD116', '#003893', '#CE1126'], [2, 1, 1]),
  rows('cr', 'Costa Rica', 5, 3, ['#002B7F', W, '#CE1126', W, '#002B7F'], [1, 1, 2, 1, 1]),
  rows('ga', 'Gabon', 4, 3, ['#009E60', '#FCD116', '#3A75C4']),
  rows('sl', 'Sierra Leone', 3, 2, ['#1EB53A', W, '#0072C6']),
  rows('mu', 'Mauritius', 3, 2, ['#EA2839', '#1A206D', '#FFD500', '#00A551']),
  rows('mg', 'Madagascar', 3, 2, ['#FC3D32', '#007E3A'], undefined, (c) => box(c, W, 0, 0, 1, 2)),
  rows('bj', 'Benin', 3, 2, ['#FCD116', '#E8112D'], undefined, (c) => box(c, '#008751', 0, 0, 1.2, 2)),
];
export const FLAGS: Flag[] = LIST.sort((a, b) => a.name.localeCompare(b.name));
export const flagOf = (id: string): Flag | undefined => FLAGS.find((f) => f.id === id);
/** Draws a flag into a box, stretched to fill it. */
export function drawFlag(c: Pen, f: Flag, x: number, y: number, w: number, h: number): void {
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.translate(x, y);
  c.scale(w / f.w, h / f.h);
  f.draw(c);
  c.restore();
}
