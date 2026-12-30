(() => {
  "use strict";
  const colors = {
    decoration: "#80bad8", particle: "#a697ff", text: "#eef5fa", pickup: "#ffe28f",
    unknown: "#ffaf78", start: "#66f0cf", finish: "#66f0cf", trigger: "#cfaafd",
  };

  function drawMarker(ctx, item, cameraX) {
    if (!colors[item.kind]) return false;
    ctx.save();
    ctx.translate(item.x - cameraX + item.w / 2, item.y + item.h / 2);
    ctx.rotate(item.rotation * Math.PI / 180);
    ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1);
    ctx.fillStyle = ctx.strokeStyle = item.tint || colors[item.kind];
    ctx.lineWidth = 1.5;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (item.kind === "text") {
      ctx.font = "bold " + Math.max(1, item.h * .7) + "px system-ui";
      ctx.fillText((item.label || "T").slice(0, 256), 0, 0);
    } else if (item.kind === "pickup" || item.kind === "particle") {
      ctx.beginPath();
      ctx.ellipse(0, 0, item.w * .34, item.h * .34, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillRect(-2, -2, 4, 4);
    } else if (item.kind === "decoration") {
      ctx.globalAlpha *= .33;
      ctx.strokeRect(-item.w / 2, -item.h / 2, item.w, item.h);
      ctx.fillRect(-1, -1, 2, 2);
    } else {
      ctx.font = "bold 11px monospace";
      ctx.fillText(item.kind === "unknown" ? "?" : String(item.sourceId), 0, 0);
      ctx.strokeRect(-item.w / 2, -item.h / 2, item.w, item.h);
    }
    ctx.restore();
    return true;
  }

  window.GDNN_drawMarker = drawMarker;
})();
