const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const {
  SHOP_TYPES_24,
  createGameState,
  dealYearCards,
  finalizeDraftForPlayer,
  autoFinalizeRemainingDraft,
  calculatePayouts
} = require("./gameLogic");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();

function makeRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? makeRoomCode() : code;
}

function sanitizeTimers(timers = {}) {
  const clamp = (v, min, max, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  return {
    draft: clamp(timers.draft, 15, 300, 45),
    trade: clamp(timers.trade, 20, 600, 120),
    build: clamp(timers.build, 15, 300, 45)
  };
}

function emitRoom(room) {
  io.to(room.code).emit("room_state", {
    code: room.code,
    hostId: room.hostId,
    status: room.status,
    timers: room.timers,
    shopCatalog: SHOP_TYPES_24,
    lobbyPlayers: room.lobbyPlayers,
    game: room.game
  });
}

function clearTimer(room) {
  if (room.interval) {
    clearInterval(room.interval);
    room.interval = null;
  }
}

function runBotActions(room) {
  const g = room.game;
  if (!g) return;

  if (g.phase === "DRAFT") {
    for (const p of g.players) {
      if (p.isBot && !p.draftSubmitted) {
        finalizeDraftForPlayer(g, p.id, p.draftPool.slice(0, p.draftKeepCount));
      }
    }
    if (g.players.every((p) => p.draftSubmitted)) {
      g.phase = "TRADE";
      g.timer = g.timers.trade;
      g.logs.push(`Tất cả đã chọn đất. Bắt đầu pha Giao dịch Năm ${g.year}.`);
    }
  } else if (g.phase === "BUILD") {
    for (const p of g.players) {
      if (!p.isBot) continue;
      const emptyPlots = g.plots.filter((pl) => pl.ownerId === p.id && !pl.shopTypeId);
      while (emptyPlots.length > 0 && p.handShops.length > 0) {
        const plot = emptyPlots.shift();
        const card = p.handShops.shift();
        plot.shopTypeId = card.typeId;
      }
    }
  }
}

function advancePhase(room) {
  const g = room.game;
  if (!g) return;

  if (g.phase === "DRAFT") {
    autoFinalizeRemainingDraft(g);
    g.phase = "TRADE";
    g.timer = g.timers.trade;
    g.logs.push(`Năm ${g.year}: Bắt đầu pha Giao dịch.`);
  } else if (g.phase === "TRADE") {
    g.phase = "BUILD";
    g.timer = g.timers.build;
    g.logs.push(`Năm ${g.year}: Bắt đầu pha Xây dựng.`);
  } else if (g.phase === "BUILD") {
    g.phase = "PAYOUT";
    calculatePayouts(g);
    g.timer = 8;
  } else if (g.phase === "PAYOUT") {
    if (g.year >= g.maxYears) {
      g.phase = "END";
      room.status = "END";
      clearTimer(room);
      g.logs.push("Kết thúc 6 năm! Đã có nhà vô địch.");
    } else {
      g.year += 1;
      g.phase = "DRAFT";
      g.timer = g.timers.draft;
      dealYearCards(g);
      g.logs.push(`Bắt đầu Năm ${g.year}: Pha Chọn đất.`);
    }
  }

  runBotActions(room);
  emitRoom(room);
}

function startTimer(room) {
  clearTimer(room);
  room.interval = setInterval(() => {
    if (!room.game || room.status !== "PLAYING") return;
    room.game.timer -= 1;
    io.to(room.code).emit("timer_tick", {
      timer: room.game.timer,
      phase: room.game.phase,
      year: room.game.year
    });
    if (room.game.timer <= 0) {
      advancePhase(room);
    }
  }, 1000);
}

io.on("connection", (socket) => {
  socket.on("create_room", ({ name, timers }) => {
    const cleanName = String(name || "Player").trim().slice(0, 20) || "Player";
    const code = makeRoomCode();
    const room = {
      code,
      hostId: socket.id,
      status: "LOBBY",
      timers: sanitizeTimers(timers),
      lobbyPlayers: [{ id: socket.id, name: cleanName, isBot: false, connected: true }],
      game: null,
      chat: [],
      interval: null
    };
    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    emitRoom(room);
  });

  socket.on("join_room", ({ code, name }) => {
    const roomCode = String(code || "").trim().toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) return socket.emit("error_msg", "Không tìm thấy mã phòng.");
    if (room.status !== "LOBBY") return socket.emit("error_msg", "Trận đấu đã bắt đầu.");
    if (room.lobbyPlayers.length >= 10) return socket.emit("error_msg", "Phòng đã đủ 10 người.");

    const cleanName = String(name || "Player").trim().slice(0, 20) || "Player";
    room.lobbyPlayers.push({ id: socket.id, name: cleanName, isBot: false, connected: true });
    socket.join(roomCode);
    socket.data.roomCode = roomCode;
    emitRoom(room);
  });

  socket.on("add_bot", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || room.status !== "LOBBY") return;
    if (room.lobbyPlayers.length >= 10) {
      return socket.emit("error_msg", "Phòng đã đủ 10 người.");
    }
    const botNum = room.lobbyPlayers.filter((p) => p.isBot).length + 1;
    room.lobbyPlayers.push({
      id: `bot_${Date.now()}_${botNum}`,
      name: `Bot ${botNum}`,
      isBot: true,
      connected: true
    });
    emitRoom(room);
  });

  socket.on("update_timers", ({ timers }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || room.status !== "LOBBY") return;
    room.timers = sanitizeTimers(timers);
    emitRoom(room);
  });

  socket.on("start_game", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;
    if (room.lobbyPlayers.length < 3) {
      return socket.emit("error_msg", "Cần tối thiểu 3 người chơi (hoặc thêm Bot) để bắt đầu.");
    }
    room.status = "PLAYING";
    room.game = createGameState(room.lobbyPlayers, room.timers);
    runBotActions(room);
    emitRoom(room);
    startTimer(room);
  });

  socket.on("submit_draft", ({ keptPlotIds }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.game || room.game.phase !== "DRAFT") return;
    const res = finalizeDraftForPlayer(
      room.game,
      socket.id,
      Array.isArray(keptPlotIds) ? keptPlotIds : []
    );
    if (!res.ok) return socket.emit("error_msg", res.error);

    if (room.game.players.every((p) => p.draftSubmitted)) {
      room.game.phase = "TRADE";
      room.game.timer = room.game.timers.trade;
      room.game.logs.push(`Tất cả đã chọn đất. Bắt đầu pha Giao dịch Năm ${room.game.year}.`);
    }
    emitRoom(room);
  });

  socket.on("build_shop", ({ plotId, shopUid }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.game || room.game.phase !== "BUILD") return;
    const g = room.game;
    const player = g.players.find((p) => p.id === socket.id);
    const plot = g.plots.find((p) => p.id === plotId);
    const shopIdx = player?.handShops.findIndex((s) => s.uid === shopUid) ?? -1;

    if (!player || !plot || shopIdx === -1) return;
    if (plot.ownerId !== player.id || plot.shopTypeId !== null) return;

    const [card] = player.handShops.splice(shopIdx, 1);
    plot.shopTypeId = card.typeId;
    g.logs.push(`${player.name} xây cửa hàng tại lô ${plot.code}.`);
    emitRoom(room);
  });

  socket.on(
    "create_trade",
    ({ toPlayerId, offerPlotIds, offerShopUids, offerMoney, wantPlotIds, wantMoney }) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room || !room.game || room.game.phase !== "TRADE") return;
      const g = room.game;
      const fromPlayer = g.players.find((p) => p.id === socket.id);
      if (!fromPlayer) return;

      const trade = {
        id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fromId: socket.id,
        toId: toPlayerId || null,
        offerPlotIds: Array.isArray(offerPlotIds) ? offerPlotIds : [],
        offerShopUids: Array.isArray(offerShopUids) ? offerShopUids : [],
        offerMoney: Math.max(0, Math.floor(Number(offerMoney) || 0)),
        wantPlotIds: Array.isArray(wantPlotIds) ? wantPlotIds : [],
        wantMoney: Math.max(0, Math.floor(Number(wantMoney) || 0))
      };
      g.trades.push(trade);
      emitRoom(room);
    }
  );

  socket.on("accept_trade", ({ tradeId }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.game || room.game.phase !== "TRADE") return;
    const g = room.game;
    const idx = g.trades.findIndex((t) => t.id === tradeId);
    if (idx === -1) return;

    const trade = g.trades[idx];
    const fromP = g.players.find((p) => p.id === trade.fromId);
    const toP = g.players.find((p) => p.id === socket.id);
    if (!fromP || !toP || fromP.id === toP.id) return;
    if (trade.toId && trade.toId !== toP.id) return;

    if (fromP.money < trade.offerMoney || toP.money < trade.wantMoney) {
      return socket.emit("error_msg", "Không đủ tiền để chốt giao dịch.");
    }
    const ownsAll = (player, ids) =>
      ids.every((id) => g.plots.find((pl) => pl.id === id)?.ownerId === player.id);
    if (!ownsAll(fromP, trade.offerPlotIds) || !ownsAll(toP, trade.wantPlotIds)) {
      return socket.emit("error_msg", "Một bên không còn sở hữu lô đất trong đề nghị.");
    }

    fromP.money = fromP.money - trade.offerMoney + trade.wantMoney;
    toP.money = toP.money - trade.wantMoney + trade.offerMoney;

    for (const id of trade.offerPlotIds) {
      const pl = g.plots.find((p) => p.id === id);
      if (pl) pl.ownerId = toP.id;
    }
    for (const id of trade.wantPlotIds) {
      const pl = g.plots.find((p) => p.id === id);
      if (pl) pl.ownerId = fromP.id;
    }

    for (const uid of trade.offerShopUids) {
      const sIdx = fromP.handShops.findIndex((s) => s.uid === uid);
      if (sIdx !== -1) {
        const [card] = fromP.handShops.splice(sIdx, 1);
        toP.handShops.push(card);
      }
    }

    g.trades.splice(idx, 1);
    g.logs.push(`Giao dịch chốt thành công giữa ${fromP.name} và ${toP.name}.`);
    emitRoom(room);
  });

  socket.on("reject_trade", ({ tradeId }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.game) return;
    room.game.trades = room.game.trades.filter((t) => t.id !== tradeId);
    emitRoom(room);
  });

  socket.on("mic_state", ({ micOn }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.game) return;
    const p = room.game.players.find((pl) => pl.id === socket.id);
    if (p) {
      p.micOn = Boolean(micOn);
      emitRoom(room);
    }
  });

  socket.on("send_chat", ({ text }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    const clean = String(text || "").trim().slice(0, 300);
    if (!clean) return;

    const senderObj =
      room.game?.players.find((p) => p.id === socket.id) ||
      room.lobbyPlayers.find((p) => p.id === socket.id);

    const msg = {
      id: Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      senderId: socket.id,
      senderName: senderObj?.name || "Ẩn danh",
      text: clean,
      ts: Date.now()
    };
    room.chat.push(msg);
    if (room.chat.length > 100) room.chat.shift();
    io.to(room.code).emit("chat_msg", msg);
  });

  socket.on("disconnect", () => {
    const code = socket.data.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;

    if (room.status === "LOBBY") {
      room.lobbyPlayers = room.lobbyPlayers.filter((p) => p.id !== socket.id);
      const remainingHumans = room.lobbyPlayers.filter((p) => !p.isBot);
      if (remainingHumans.length === 0) {
        clearTimer(room);
        rooms.delete(code);
        return;
      }
      if (room.hostId === socket.id) {
        room.hostId = remainingHumans[0].id;
      }
      emitRoom(room);
    } else if (room.game) {
      const p = room.game.players.find((pl) => pl.id === socket.id);
      if (p) {
        p.connected = false;
        p.micOn = false;
      }
      emitRoom(room);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Chinatown Online running on http://localhost:${PORT}`);
});
