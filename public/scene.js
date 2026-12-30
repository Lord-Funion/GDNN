(() => {
  "use strict";

  const FLOOR = 590;
  function gradient(c, y, h, stops) {
    const g = c.createLinearGradient(0, y, 0, y + h);
    stops.forEach((color, i) => g.addColorStop(i / (stops.length - 1), color));
    return g;
  }
  function shape(c, points, fill, stroke, line = 1) {
    c.beginPath();
    points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
    c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.lineWidth = line; c.strokeStyle = stroke; c.stroke(); }
  }

  // Cache the detailed skyline so a generation only pays for one blit per frame.
  const skies = new Map();
  function sky(c, compact) {
    if (!document.createElement) return;
    if (!skies.has(compact)) {
      const layer = document.createElement("canvas");
      layer.width = 1280;
      layer.height = FLOOR;
      const g = layer.getContext("2d");
      let seed = 721;
      const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
      const top = compact ? 318 : 0;
      const h = FLOOR - top;
      g.fillStyle = gradient(g, top, h, ["#0d0e34", "#272069", "#633baf", "#c161bd", "#fc9b92"]);
      g.fillRect(0, top, 1280, h);
      const sx = 842, sy = top + h * .57, radius = compact ? 76 : 116;
      const glow = g.createRadialGradient(sx, sy, 0, sx, sy, radius * 3.6);
      glow.addColorStop(0, "#ffbc83");
      glow.addColorStop(.37, "#ff76a799");
      glow.addColorStop(1, "#f15cb000");
      g.fillStyle = glow;
      g.fillRect(0, top, 1280, h);
      for (let i = 0; i < (compact ? 245 : 520); i++) {
        const x = rand() * 1280, y = top + rand() * h * .7, size = rand() * 1.7 + .4;
        g.globalAlpha = rand() * .8 + .12;
        g.fillStyle = "#e9eeff";
        g.fillRect(x, y, size, size);
        if (i % 13 === 0) {
          g.fillRect(x - 3, y, 7, .8);
          g.fillRect(x, y - 3, .8, 7);
        }
      }
      g.globalAlpha = 1;
      g.save();
      g.beginPath();
      g.arc(sx, sy, radius, 0, Math.PI * 2);
      g.clip();
      g.fillStyle = gradient(g, sy - radius, 2 * radius, ["#fff5bb", "#ffb680", "#ff718a", "#fd3f94"]);
      g.fillRect(sx - radius, sy - radius, radius * 2, radius * .88);
      for (let i = 0; i < 10; i++) g.fillRect(sx - radius, sy + radius * (i * .12 - .1), radius * 2, radius * (.108 - i * .009));
      g.restore();
      for (const r of [1.14, 1.48, 2.08]) {
        g.strokeStyle = "#ffe1fc28";
        g.beginPath();
        g.arc(sx, sy, radius * r, 0, 2 * Math.PI);
        g.stroke();
      }
      for (let i = 0; i < 34; i++) {
        const x = rand() * 1280, y = top + h * (.33 + rand() * .45);
        g.fillStyle = "#ffb5f01a";
        g.fillRect(x, y, rand() * 130, 1 + rand() * 2);
      }
      // Angular ridges and their sun-facing facets.
      for (let row = 0; row < 3; row++) {
        const base = FLOOR - h * (.26 - row * .08);
        const shades = ["#58388e", "#372775", "#231c58"];
        for (let x = -140; x < 1380; x += 72 + rand() * 88) {
          const w = 115 + rand() * 142, px = x + w * (.22 + rand() * .53);
          const py = base - h * (.05 + rand() * .34) * Math.min(1, Math.abs(px - sx) / 240 + .09);
          const foot = base + 31;
          shape(g, [[x - 50,foot],[px,py],[x+w+45,foot]], shades[row]);
          const edge = px < sx ? x+w+45 : x-50;
          shape(g, [[px,py],[edge,foot],[px+(edge-px)*.38,foot],[px+(edge-px)*.22,py+(foot-py)*.39]],
            ["#9151ae","#633b9c","#443080"][row]);
          g.fillStyle = shades[row];
          g.fillRect(x - 50, foot - 1, w + 96, FLOOR - foot + 1);
        }
      }
      for (let layer = 0; layer < 2; layer++) {
        for (let x = -8; x < 1280;) {
          const w = 9 + Math.floor(rand() * 34);
          const y = FLOOR - (layer ? 8 : 24) - Math.round(rand() ** 2 * (layer ? 48 : 86));
          g.fillStyle = layer ? "#100f31" : "#211947";
          g.fillRect(x, y, w, FLOOR - y);
          if (rand() > .56) {
            g.fillRect(x + w * .25, y - 6, w / 2, 8);
            g.fillRect(x + w * .5, y - 20, 1, 18);
            g.fillStyle = "#ff97d0";
            g.fillRect(x + w * .5 - 1, y - 21, 2, 2);
          }
          for (let j = 3; j < w - 3; j += 6) for (let k = y + 4; k < FLOOR; k += 7) {
            if (rand() < .62) continue;
            g.fillStyle = rand() > .56 ? "#db89ff77" : "#7f95ff66";
            g.fillRect(x + j, k, 3, 2);
          }
          x += w + rand() * 3;
        }
      }
      skies.set(compact, layer);
    }
    c.drawImage(skies.get(compact), 0, 0);
  }

  function floor(c, left, width, camera) {
    c.save();
    c.beginPath();
    c.rect(left, FLOOR, width, 132);
    c.clip();
    c.fillStyle = gradient(c, FLOOR, 100, ["#392565", "#191435", "#0e1022"]);
    c.fillRect(left, FLOOR, width, 132);
    c.strokeStyle = "#a785fa55";
    c.lineWidth = 1;
    c.beginPath();
    for (let i = -70 - camera % 58; i < 1390; i += 58) {
      c.moveTo(i, FLOOR);
      c.lineTo(i + (i - 640) * .58, 720);
    }
    for (const y of [7, 17, 32, 54, 84, 125]) {
      c.moveTo(left, FLOOR + y); c.lineTo(left + width, FLOOR + y);
    }
    c.stroke();
    c.shadowColor = "#ab79ff";
    c.shadowBlur = 12;
    c.fillStyle = "#dbcbff";
    c.fillRect(left, FLOOR, width, 3);
    c.restore();
  }

  function obstacle(c, o, camera) {
    if (!["block","spike","slope"].includes(o.kind)) return false;
    const w = o.w / 2, h = o.h / 2;
    c.save();
    c.translate(o.x - camera + w, o.y + h);
    c.rotate((o.rotation || 0) * Math.PI / 180);
    c.scale(o.flipX ? -1 : 1, o.flipY ? -1 : 1);
    c.lineJoin = "round";
    if (o.kind === "spike") {
      c.shadowColor = "#ff52b6";
      c.shadowBlur = 10;
      shape(c, [[-w,h],[0,-h],[w,h]], gradient(c,-h,h*2,["#ffb2d9","#ce3f9e","#421a62"]), "#ffcdf2", 2);
      c.shadowBlur = 0;
      shape(c, [[-w*.66,h*.86],[0,-h*.47],[w*.66,h*.86]], "#381240");
      shape(c, [[0,-h*.47],[0,h*.86],[w*.66,h*.86]], "#86245c");
    } else {
      const slope = o.kind === "slope";
      const points = slope ? [[-w,h],[w,-h],[w,h]] : [[-w,-h],[w,-h],[w,h],[-w,h]];
      shape(c, points, gradient(c,-h,h*2,["#5835b0","#21184b","#141334"]), o.tint || "#bdabff", 2);
      shape(c, points.map(([x,y]) => [x*.68,y*.68]), "#201747", "#8e79ff8c", 1);
      if (!slope) shape(c, [[-w,-h],[-w*.68,-h*.68],[w*.68,-h*.68],[w,-h]], "#dcbcff66");
    }
    c.restore();
    return true;
  }

  function bot(c, size) {
    c.save();
    c.scale(size / 40, size / 40);
    c.shadowColor = "#50f9ec";
    c.shadowBlur = 14;
    c.lineJoin = "round";
    shape(c, [[-19,-19],[11,-19],[19,-11],[19,19],[-19,19]], "#44f4d5", "#d4fffc", 2.4);
    c.shadowBlur = 0;
    c.fillStyle = "#11304a";
    c.fillRect(-12,-9,27,16);
    c.fillStyle = "#baffff";
    c.fillRect(-5,-6,4,9); c.fillRect(7,-6,4,9);
    c.fillStyle = "#179a9e";
    c.fillRect(-13,12,25,3);
    c.restore();
  }

  function sample(c, now) {
    floor(c, 0, 1280, 0);
    for (const [x,y,n] of [[-15,1,3],[100,1,2],[546,1,3],[682,2,2],[1008,1,1],[1050,2,3],[1218,1,2]]) {
      for (let i = 0; i < n; i++) for (let j = 1; j <= y; j++)
        obstacle(c, {kind:"block",x:x+i*42,y:FLOOR-j*42,w:42,h:42},0);
    }
    for (const x of [234,378,420,462,820,862,1160])
      obstacle(c, {kind:"spike",x,y:FLOOR-42,w:42,h:42},0);
    const t = .53 + Math.sin(now * .0014) * .075;
    const point = u => [213 + 380*u, 566 - 515*u*(1-u) - 42*u];
    c.save();
    c.setLineDash([5,8]);
    c.strokeStyle = "#cffffee6";
    c.lineWidth = 2;
    c.beginPath();
    for (let i = 0; i <= 100; i++) c.lineTo(...point(i/100));
    c.stroke();
    c.setLineDash([]);
    for (let i = 5; i >= 0; i--) {
      const u = t - i * .044;
      c.save();
      c.globalAlpha = i ? .5 - i*.083 : 1;
      c.translate(...point(u));
      c.rotate(u * 4.4);
      bot(c, i ? 34 : 46);
      c.restore();
    }
    c.translate(943, 486);
    c.shadowColor = "#49ffdc"; c.shadowBlur = 16;
    c.strokeStyle = "#8effff"; c.lineWidth = 3;
    c.beginPath(); c.arc(0,0,16,0,Math.PI*2); c.stroke();
    c.beginPath(); c.arc(0,0,8,0,Math.PI*2); c.fillStyle = "#5dfbe1"; c.fill();
    c.rotate(now * .0009);
    c.setLineDash([4,8]); c.lineWidth = 1.7;
    c.beginPath(); c.arc(0,0,25,0,Math.PI*2); c.stroke();
    c.restore();
  }

  window.GDNN_scene = { sky, floor, obstacle, bot, sample };
})();
