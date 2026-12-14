const canvas = wx.getSharedCanvas();
const ctx = canvas.getContext("2d");
const key = "pixel_cleanup_highest_clear_v1";
const pageSize = 8;
const weekStorageKey = "pixel_cleanup_week_v1";
let activeWeek = "", weekRequest = null, updatingWeek = false;
function weeklyScore(data, week) {
  try {
    const record = JSON.parse((data || []).find(item => item.key === weekStorageKey)?.value);
    return record.weekKey === week && Number.isInteger(record.weekScore) && record.weekScore > 0 && record.weekScore <= 1020 ? record.weekScore : 0;
  } catch (_) { return 0; }
}
function queueWeek(message) {
  const {weekKey, weekScore} = message;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekKey) || !Number.isInteger(weekScore) || weekScore < 0 || weekScore > 1020) return;
  if (!weekRequest || weekKey > weekRequest.weekKey || weekKey === weekRequest.weekKey && weekScore > weekRequest.weekScore) weekRequest = {weekKey, weekScore};
  updateWeek();
}
function updateWeek() {
  if (updatingWeek || !weekRequest) return;
  const target = weekRequest;
  weekRequest = null;
  updatingWeek = true;
  const done = () => {
    updatingWeek = false;
    if (weekRequest) updateWeek();
    else if (activeWeek) loadFriends();
  };
  wx.getUserCloudStorage({
    keyList: [weekStorageKey],
    success({KVDataList}) {
      let stored;
      try { stored = JSON.parse((KVDataList || []).find(item => item.key === weekStorageKey)?.value); } catch (_) {}
      if (!target.weekScore || stored?.weekKey > target.weekKey || weeklyScore(KVDataList, target.weekKey) >= target.weekScore) { done(); return; }
      wx.setUserCloudStorage({
        KVDataList: [{key:weekStorageKey, value:JSON.stringify(target)}],
        success:done, fail:done
      });
    },
    fail:done
  });
}
let players = [], avatars = [], page = 0, status = "正在读取好友关卡进度", requestId = 0;
let highestSent = 0, syncing = false, queued = 0, refreshAfterSync = false;
function text(value, x, y, size, color, align = "left", maxWidth) {
  ctx.font = "bold " + size + "px sans-serif";
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  if (maxWidth) ctx.fillText(value, x, y, maxWidth);
  else ctx.fillText(value, x, y);
}
const trophyColors = [
  ["#74400e", "#a95711", "#e9a128", "#fff0a5", "#ffcb50"],
  ["#3a526b", "#617b98", "#a4bbd0", "#f5fcff", "#c0ddf3"],
  ["#662f24", "#9d503a", "#ce8160", "#ffdfbf", "#efab85"]
];
function trophy(x, y, place) {
  const [outline, dark, metal, light, glow] = trophyColors[place];
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const halo = ctx.createRadialGradient(0, -3, 3, 0, -3, 24);
  halo.addColorStop(0, glow + "00");
  halo.addColorStop(.62, glow + "25");
  halo.addColorStop(.82, glow + "85");
  halo.addColorStop(1, glow + "00");
  ctx.fillStyle = halo;
  ctx.fillRect(-24, -27, 48, 48);
  ctx.fillStyle = "#50331e32";
  ctx.beginPath();
  ctx.ellipse(0, 20, 17, 2.8, 0, 0, Math.PI * 2);
  ctx.fill();

  const polish = ctx.createLinearGradient(-16, 0, 16, 0);
  for (const [stop, color] of [[0,dark],[.19,metal],[.34,light],[.46,metal],[.69,dark],[.86,metal],[1,dark]]) {
    polish.addColorStop(stop,color);
  }
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 11, -12);
    ctx.bezierCurveTo(side * 24, -19, side * 24, -2, side * 10, 0);
    ctx.strokeStyle = outline;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = polish;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(-4, 4);
  ctx.lineTo(4, 4);
  ctx.quadraticCurveTo(3, 10, 8, 12);
  ctx.quadraticCurveTo(14, 12, 14, 16);
  ctx.quadraticCurveTo(14, 19, 10, 19);
  ctx.lineTo(-10, 19);
  ctx.quadraticCurveTo(-14, 19, -14, 16);
  ctx.quadraticCurveTo(-14, 12, -8, 12);
  ctx.quadraticCurveTo(-3, 10, -4, 4);
  ctx.closePath();
  ctx.fillStyle = polish;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.6;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-9, 14.5);
  ctx.quadraticCurveTo(0, 13.3, 9, 14.5);
  ctx.lineWidth = 1;
  ctx.strokeStyle = light;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-15, -14);
  ctx.lineTo(15, -14);
  ctx.bezierCurveTo(15, -2, 9, 8, 0, 8);
  ctx.bezierCurveTo(-9, 8, -15, -2, -15, -14);
  ctx.closePath();
  ctx.fillStyle = polish;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();

  const lip = ctx.createLinearGradient(0, -19, 0, -10);
  lip.addColorStop(0, light);
  lip.addColorStop(.48, dark);
  lip.addColorStop(1, metal);
  ctx.beginPath();
  ctx.ellipse(0, -14.6, 15, 3.65, 0, 0, Math.PI * 2);
  ctx.fillStyle = lip;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-13, -15);
  ctx.quadraticCurveTo(-4, -18.5, 7, -16.9);
  ctx.strokeStyle = light;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-10, -9);
  ctx.quadraticCurveTo(-10, -4, -7, -.8);
  ctx.strokeStyle = "#ffffffbb";
  ctx.lineWidth = 1.45;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(13, -21);
  ctx.lineTo(14, -17);
  ctx.lineTo(18, -16);
  ctx.lineTo(14, -15);
  ctx.lineTo(13, -11);
  ctx.lineTo(12, -15);
  ctx.lineTo(8, -16);
  ctx.lineTo(12, -17);
  ctx.closePath();
  ctx.fillStyle = "#fffaf0";
  ctx.fill();
  ctx.restore();
}
let readError = "";
function draw() {
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.clearRect(0, 0, 350, 528);
  if (!players.length) {
    text(status, 175, 65, 14, "#50331e", "center");
    if (readError) for (const [i, line] of (readError.match(/.{1,28}/gu) || []).entries()) text(line, 175, 96 + i * 18, 11, "#50331e", "center", 320);
    return;
  }
  const pages = Math.ceil(players.length / pageSize);
  page = Math.min(pages - 1, Math.max(0, page));
  const offset = page * pageSize;
  players.slice(offset, offset + pageSize).forEach((player, i) => {
    var _a;
    const rank = offset + i, y = 9 + i * 61, mid = y + 27;
    ctx.fillStyle = rank < 3 ? "#fff0d3" : "#f7e7ce";
    ctx.fillRect(3, y, 344, 54);
    if (rank < 3) {
      trophy(30, mid, rank);
      ctx.save();
      ctx.beginPath();
      ctx.arc(80, mid, 17, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = "#dec09c";
      ctx.fillRect(63, mid - 17, 34, 34);
      if ((_a = avatars[rank]) == null ? void 0 : _a.loaded) ctx.drawImage(avatars[rank].image, 63, mid - 17, 34, 34);
      else text("友", 80, mid, 15, "#6d4b31", "center");
      ctx.restore();
    } else text(rank + 1, 30, mid, 15, "#69503d", "center");
    text(player.name, rank < 3 ? 106 : 59, mid, 16, "#382820", "left", rank < 3 ? 145 : 190);
    text(activeWeek ? player.stage + " 幅" : "第" + player.stage + "关", 326, mid, 15, "#754514", "right");
  });
  text("第 " + (page + 1) + " / " + pages + " 页", 175, 510, 13, "#69503d", "center");
}
function score(data) {
  var _a;
  const value = Number((_a = (data || []).find((item) => item.key === key)) == null ? void 0 : _a.value);
  return Number.isInteger(value) && value > 0 && value <= 1020 ? value : 0;
}
function loadFriends() {
  const id = ++requestId;
  const week = activeWeek;
  readError = "";
  status = "正在读取好友关卡进度";
  players = [];
  avatars = [];
  draw();
  wx.getFriendCloudStorage({
    keyList: [week ? weekStorageKey : key],
    success({ data }) {
      if (id !== requestId) return;
      players = (data || []).map((friend) => ({
        name: friend.nickname || friend.nickName || "微信好友",
        avatar: friend.avatarUrl,
        stage: week ? weeklyScore(friend.KVDataList, week) : score(friend.KVDataList)
      })).filter((friend) => friend.stage > 0).sort((a, b) => b.stage - a.stage);
      status = week ? "本周暂无好友通关记录" : "暂无好友关卡进度";
      players.slice(0, 3).forEach((player, i) => {
        if (!player.avatar) return;
        const image = wx.createImage();
        const avatar = { image, loaded: false };
        avatars[i] = avatar;
        image.onload = () => {
          if (id === requestId) {
            avatar.loaded = true;
            draw();
          }
        };
        image.src = player.avatar;
      });
      draw();
    },
    fail(error) {
      if (id === requestId) {
        const code = error && error.errCode;
        console.warn("[friend-rank] getFriendCloudStorage", code, error && error.errMsg);
        status = code == null ? "微信好友数据读取失败" : "微信好友数据读取失败（" + code + "）";
        readError = String((error && (error.errMsg || error.message)) || "微信未返回详细错误").replace(/\s+/g, " ").slice(0, 140);
        draw();
      }
    }
  });
}
function synchronize(stage, refresh = false) {
  if (Number.isInteger(stage) && stage > 0 && stage <= 1020) queued = Math.max(queued, stage);
  refreshAfterSync = refreshAfterSync || refresh;
  if (syncing) return;
  if (queued <= highestSent) {
    queued = 0;
    if (refreshAfterSync) {
      refreshAfterSync = false;
      loadFriends();
    }
    return;
  }
  const target = queued;
  queued = 0;
  syncing = true;
  const done = () => {
    syncing = false;
    synchronize(0);
  };
  wx.getUserCloudStorage({
    keyList: [key],
    success({ KVDataList }) {
      highestSent = Math.max(highestSent, score(KVDataList));
      if (target <= highestSent) {
        done();
        return;
      }
      wx.setUserCloudStorage({
        KVDataList: [{ key, value: String(target) }],
        success() {
          highestSent = target;
          done();
        },
        fail: done
      });
    },
    fail: done
  });
}
wx.onMessage((message) => {
  if (message.type === "week-open") {
    activeWeek = message.weekKey;
    page = 0;
    loadFriends();
    queueWeek(message);
  }
  if (message.type === "week-progress") queueWeek(message);
  if (message.type === "open") {
    activeWeek = "";
    page = 0;
    synchronize(message.stage, true);
  }
  if (message.type === "progress") synchronize(message.stage);
  if (message.type === "page") {
    page += message.delta === 1 ? 1 : -1;
    draw();
  }
});
