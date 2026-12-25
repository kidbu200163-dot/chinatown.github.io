const PLAYER_COLORS = [
  "#ff4d6d",
  "#38bdf8",
  "#4ade80",
  "#facc15",
  "#c084fc",
  "#fb923c",
  "#f472b6",
  "#2dd4bf",
  "#a3e635",
  "#e2e8f0"
];

const SHOP_TYPES_24 = [
  // 12 loại gốc
  { id: "restaurant", name: "Nhà hàng", icon: "🍜", max: 6, group: "classic" },
  { id: "tea_house", name: "Tiệm trà", icon: "🍵", max: 4, group: "classic" },
  { id: "flower_shop", name: "Tiệm hoa", icon: "🌸", max: 3, group: "classic" },
  { id: "clinic", name: "Phòng khám", icon: "🏥", max: 5, group: "classic" },
  { id: "pharmacy", name: "Hiệu thuốc", icon: "💊", max: 4, group: "classic" },
  { id: "photo_studio", name: "Tiệm ảnh", icon: "📷", max: 3, group: "classic" },
  { id: "bakery", name: "Tiệm bánh", icon: "🥐", max: 5, group: "classic" },
  { id: "bookshop", name: "Hiệu sách", icon: "📚", max: 4, group: "classic" },
  { id: "supermarket", name: "Siêu thị", icon: "🛒", max: 6, group: "classic" },
  { id: "tailor", name: "Nhà may", icon: "🧵", max: 3, group: "classic" },
  { id: "jewelry", name: "Tiệm vàng", icon: "💎", max: 5, group: "classic" },
  { id: "bank", name: "Ngân hàng", icon: "🏦", max: 6, group: "classic" },

  // 12 loại mới
  { id: "banh_mi_cafe", name: "Bánh Mì & Cafe", icon: "🥖", max: 3, group: "modern" },
  { id: "barber", name: "Tiệm cắt tóc", icon: "💈", max: 3, group: "modern" },
  { id: "convenience_24h", name: "Tiện lợi 24h", icon: "🏪", max: 3, group: "modern" },
  { id: "milk_tea", name: "Trà sữa", icon: "🧋", max: 4, group: "modern" },
  { id: "boardgame_cafe", name: "Boardgame Cafe", icon: "🎲", max: 4, group: "modern" },
  { id: "gym_yoga", name: "Gym & Yoga", icon: "🏋️", max: 4, group: "modern" },
  { id: "mini_cinema", name: "Rạp mini", icon: "🎬", max: 5, group: "modern" },
  { id: "gaming_center", name: "Gaming Center", icon: "🎮", max: 5, group: "modern" },
  { id: "spa", name: "Spa", icon: "💆", max: 5, group: "modern" },
  { id: "mall", name: "TTTM", icon: "🏬", max: 6, group: "modern" },
  { id: "resort_hotel", name: "Khách sạn", icon: "🏨", max: 6, group: "modern" },
  { id: "rooftop_bar", name: "Rooftop Bar", icon: "🍸", max: 6, group: "modern" }
];

const PAYOUT_TABLE = {
  3: [10000, 30000, 60000],
  4: [10000, 25000, 50000, 80000],
  5: [10000, 25000, 45000, 75000, 110000],
  6: [10000, 25000, 45000, 70000, 100000, 140000]
};

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getGridForPlayers(n) {
  const grids = {
    3: { cols: 9, rows: 6 },
    4: { cols: 9, rows: 8 },
    5: { cols: 17, rows: 5 },
    6: { cols: 12, rows: 9 },
    7: { cols: 14, rows: 9 },
    8: { cols: 12, rows: 12 },
    9: { cols: 18, rows: 9 },
    10: { cols: 15, rows: 12 }
  };
  return grids[n] || { cols: 12, rows: 10 };
}

function getDraftRule(playerCount, year) {
  if (playerCount >= 6) {
    if (year === 1) return { draw: 5, keep: 3 };
    if (year <= 4) return { draw: 4, keep: 3 };
    return { draw: 3, keep: 2 };
  }
  if (year <= 4) return { draw: 4, keep: 3 };
  return { draw: 3, keep: 2 };
}

function createGameState(players, timers) {
  const n = players.length;
  const { cols, rows } = getGridForPlayers(n);
  const totalPlots = n === 5 ? 85 : n * 18;
  const districts = Math.max(4, Math.ceil(n * 1.2));

  const activeShopCount = n <= 4 ? 12 : n <= 7 ? 18 : 24;
  const activeShops = SHOP_TYPES_24.slice(0, activeShopCount);
  const copiesPerShop = Math.max(3, Math.round((n * 10) / activeShopCount));

  const shopDeck = shuffle(
    activeShops.flatMap((shop, idx) =>
      Array.from({ length: copiesPerShop }, (_, c) => ({
        uid: `${shop.id}_${idx}_${c}_${Math.random().toString(36).slice(2, 6)}`,
        typeId: shop.id
      }))
    )
  );

  const plots = [];
  for (let i = 0; i < totalPlots; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const district = Math.min(districts - 1, Math.floor((i / totalPlots) * districts));
    plots.push({
      id: i + 1,
      code: `#${i + 1}`,
      r,
      c,
      district,
      ownerId: null,
      shopTypeId: null
    });
  }

  const landDeck = shuffle(plots.map((p) => p.id));

  const initializedPlayers = players.map((p, idx) => ({
    ...p,
    color: PLAYER_COLORS[idx % PLAYER_COLORS.length],
    money: 50000,
    handShops: [],
    draftPool: [],
    draftKeepCount: 0,
    draftSubmitted: false,
    micOn: false,
    connected: true
  }));

  const state = {
    year: 1,
    maxYears: 6,
    phase: "DRAFT", // DRAFT | TRADE | BUILD | PAYOUT | END
    timer: timers.draft,
    timers,
    cols,
    rows,
    districts,
    activeShopCount,
    plots,
    landDeck,
    shopDeck,
    players: initializedPlayers,
    trades: [],
    lastPayouts: {},
    logs: [`Bắt đầu trận ${n} người chơi (${totalPlots} lô đất, ${shopDeck.length} thẻ cửa hàng).`]
  };

  dealYearCards(state);
  return state;
}

function dealYearCards(state) {
  const n = state.players.length;
  const shopDrawPerPlayer = state.year <= 3 ? 3 : 2;

  for (const player of state.players) {
    const rule = getDraftRule(n, state.year);
    const drawn = state.landDeck.splice(0, rule.draw);
    player.draftPool = drawn;
    player.draftKeepCount = Math.min(rule.keep, drawn.length);
    player.draftSubmitted = false;

    const drawnShops = state.shopDeck.splice(0, shopDrawPerPlayer);
    player.handShops.push(...drawnShops);
  }
}

function finalizeDraftForPlayer(state, playerId, keptPlotIds) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.draftSubmitted) return { ok: false, error: "Đã chốt chọn đất." };

  const poolSet = new Set(player.draftPool);
  const validKept = [...new Set(keptPlotIds)].filter((id) => poolSet.has(id));
  const needed = player.draftKeepCount;

  let finalKept = validKept.slice(0, needed);
  if (finalKept.length < needed) {
    for (const id of player.draftPool) {
      if (!finalKept.includes(id)) {
        finalKept.push(id);
        if (finalKept.length === needed) break;
      }
    }
  }

  for (const plotId of finalKept) {
    const plot = state.plots.find((p) => p.id === plotId);
    if (plot && plot.ownerId === null) {
      plot.ownerId = player.id;
    }
  }

  const discarded = player.draftPool.filter((id) => !finalKept.includes(id));
  state.landDeck.push(...discarded);
  player.draftPool = [];
  player.draftSubmitted = true;

  state.logs.push(`Năm ${state.year}: ${player.name} giữ ${finalKept.length} lô đất.`);
  return { ok: true };
}

function autoFinalizeRemainingDraft(state) {
  for (const player of state.players) {
    if (!player.draftSubmitted) {
      finalizeDraftForPlayer(state, player.id, player.draftPool.slice(0, player.draftKeepCount));
    }
  }
}

function calculatePayouts(state) {
  const plotMap = new Map(state.plots.map((p) => [`${p.r},${p.c}`, p]));
  const visited = new Set();
  const payouts = Object.fromEntries(state.players.map((p) => [p.id, 0]));

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
  ];

  for (const plot of state.plots) {
    const key = `${plot.r},${plot.c}`;
    if (visited.has(key) || !plot.ownerId || !plot.shopTypeId) continue;

    const shopMeta = SHOP_TYPES_24.find((s) => s.id === plot.shopTypeId);
    if (!shopMeta) continue;

    const queue = [plot];
    const cluster = [];
    visited.add(key);

    while (queue.length > 0) {
      const cur = queue.shift();
      cluster.push(cur);

      for (const [dr, dc] of dirs) {
        const nk = `${cur.r + dr},${cur.c + dc}`;
        const next = plotMap.get(nk);
        if (
          next &&
          !visited.has(nk) &&
          next.ownerId === plot.ownerId &&
          next.shopTypeId === plot.shopTypeId
        ) {
          visited.add(nk);
          queue.push(next);
        }
      }
    }

    const size = Math.min(cluster.length, shopMeta.max);
    const table = PAYOUT_TABLE[shopMeta.max] || PAYOUT_TABLE[4];
    const amount = table[size - 1] || 10000;
    payouts[plot.ownerId] = (payouts[plot.ownerId] || 0) + amount;
  }

  for (const player of state.players) {
    player.money += payouts[player.id] || 0;
  }

  state.lastPayouts = payouts;
  state.logs.push(`Tổng kết lợi nhuận Năm ${state.year}.`);
}

module.exports = {
  SHOP_TYPES_24,
  getDraftRule,
  createGameState,
  dealYearCards,
  finalizeDraftForPlayer,
  autoFinalizeRemainingDraft,
  calculatePayouts
};
