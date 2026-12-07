(function () {
  "use strict";

  var CATEGORIES = [
    { key: "military", label: "Military", color: "#e0625c", allowNegative: true },
    { key: "treasury", label: "Treasury", color: "#f0c15c" },
    { key: "wonders", label: "Wonders", color: "#4dd0e8" },
    { key: "civilian", label: "Civilian", color: "#60a5fa" },
    { key: "scientific", label: "Scientific", color: "#4ade80" },
    { key: "commerce", label: "Commerce", color: "#f0955c" },
    { key: "guilds", label: "Guilds", color: "#c084fc" }
  ];

  var WONDERS = [
    "Colossus of Rhodes",
    "Lighthouse of Alexandria",
    "Great Library",
    "Hanging Gardens",
    "Mausoleum of Halicarnassus",
    "Pyramids of Giza",
    "Statue of Zeus",
    "Temple of Artemis"
  ];

  var state = {
    players: [],
    games: [],
    playerCount: 4,
    sheet: [], // { playerId, playerName, wonder, scores: {key: n} }
    selectedGameId: null,
    selectedPlayerName: null,
    playerDetailOrigin: "players",
    pendingDeleteGameId: null,
    editingGameId: null,
    sheetBeforeEdit: null
  };

  // ---------------- API ----------------

  function api(path, opts) {
    return fetch(path, opts).then(function (res) {
      if (!res.ok) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          throw new Error(body.error || ("Request failed: " + res.status));
        });
      }
      if (res.status === 204) return null;
      return res.json().catch(function () { return null; });
    });
  }

  function loadPlayers() {
    return api("/api/players").then(function (data) {
      state.players = Array.isArray(data) ? data : [];
    }).catch(function () { state.players = state.players || []; });
  }

  function loadGames() {
    return api("/api/games").then(function (data) {
      state.games = Array.isArray(data) ? data : [];
    }).catch(function () { state.games = state.games || []; });
  }

  // ---------------- Helpers ----------------

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  var toastTimer = null;
  function toast(msg) {
    var t = $("#toast");
    t.textContent = msg;
    t.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("is-visible"); }, 2200);
  }

  function emptySheetEntry(index) {
    return {
      playerId: null,
      playerName: "Player " + (index + 1),
      wonder: WONDERS[index % WONDERS.length],
      scores: (function () {
        var s = {};
        CATEGORIES.forEach(function (c) { s[c.key] = 0; });
        return s;
      })()
    };
  }

  function ensureSheetLength(n) {
    while (state.sheet.length < n) {
      state.sheet.push(emptySheetEntry(state.sheet.length));
    }
    state.sheet.length = n;
  }

  function total(entry) {
    var t = 0;
    CATEGORIES.forEach(function (c) { t += Number(entry.scores[c.key]) || 0; });
    return t;
  }

  // ---------------- Share ----------------

  function shareApp() {
    var url = window.location.origin + window.location.pathname;
    var shareData = {
      title: "7 Wonders: Hall of Legends — Score Tracker",
      text: "Score our 7 Wonders games together — everyone sees the same players, rankings, and trends.",
      url: url
    };
    if (navigator.share) {
      navigator.share(shareData).catch(function () { /* user cancelled — no-op */ });
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        toast("Link copied — send it to your group!");
      }).catch(function () {
        toast(url);
      });
      return;
    }
    toast(url);
  }

  // ---------------- Navigation ----------------

  function show(viewName) {
    $all(".view").forEach(function (v) {
      v.classList.toggle("is-hidden", v.getAttribute("data-view") !== viewName);
    });
    if (viewName === "players") renderPlayerGrid();
    if (viewName === "rankings") renderRankings();
    if (viewName === "trends") renderTrends();
    if (viewName === "history") renderHistory();
    if (viewName === "game-detail") renderGameDetail(state.selectedGameId);
    if (viewName === "player-detail") renderPlayerDetail(state.selectedPlayerName);
    window.scrollTo(0, 0);
  }

  function openGameDetail(gameId) {
    state.selectedGameId = gameId;
    show("game-detail");
  }

  function openPlayerDetail(name, originView) {
    state.selectedPlayerName = name;
    state.playerDetailOrigin = originView || "players";
    show("player-detail");
  }

  // ---------------- Player count pills ----------------

  function renderPlayerCountPills() {
    var wrap = $("#playercount-pills");
    wrap.innerHTML = "";
    for (var n = 2; n <= 7; n++) {
      (function (n) {
        var b = el("button", "pill" + (n === state.playerCount ? " is-selected" : ""), String(n));
        b.type = "button";
        b.addEventListener("click", function () {
          state.playerCount = n;
          ensureSheetLength(n);
          renderPlayerCountPills();
          renderSheetTable();
        });
        wrap.appendChild(b);
      })(n);
    }
  }

  // ---------------- Scoring sheet ----------------

  function playerOptionsHtml(selectedId, selectedName) {
    var html = "";
    var found = false;
    state.players.forEach(function (p) {
      var sel = p.id === selectedId ? " selected" : "";
      if (sel) found = true;
      html += '<option value="' + p.id + '"' + sel + ">" + escapeHtml(p.name) + "</option>";
    });
    if (!found) {
      html = '<option value="" selected>' + escapeHtml(selectedName) + "</option>" + html;
    }
    return html;
  }

  function wonderOptionsHtml(selected) {
    var list = selected && WONDERS.indexOf(selected) === -1 ? [selected].concat(WONDERS) : WONDERS;
    return list.map(function (w) {
      return '<option value="' + escapeHtml(w) + '"' + (w === selected ? " selected" : "") + ">" + escapeHtml(w) + "</option>";
    }).join("");
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function renderSheetTable() {
    ensureSheetLength(state.playerCount);

    var headRow = $("#sheet-head-row");
    headRow.innerHTML = '<th class="cat-col">Categories</th>';
    state.sheet.forEach(function (entry, i) {
      var th = el("th", "player-col-head");
      th.innerHTML =
        '<select class="player-name-select" data-idx="' + i + '" data-role="name">' +
          playerOptionsHtml(entry.playerId, entry.playerName) +
        "</select>" +
        '<select class="player-wonder-select" data-idx="' + i + '" data-role="wonder">' +
          wonderOptionsHtml(entry.wonder) +
        "</select>";
      headRow.appendChild(th);
    });

    var body = $("#sheet-body");
    body.innerHTML = "";
    CATEGORIES.forEach(function (cat) {
      var tr = el("tr", "cat-row");
      var labelTd = el("td", "cat-col");
      labelTd.innerHTML = '<span class="cat-label-cell"><span class="cat-dot" style="background:' + cat.color + '"></span>' + cat.label + "</span>";
      tr.appendChild(labelTd);

      state.sheet.forEach(function (entry, i) {
        var td = el("td");
        var val = Number(entry.scores[cat.key]) || 0;
        td.innerHTML =
          '<span class="stepper" data-idx="' + i + '" data-key="' + cat.key + '">' +
            '<button type="button" class="minus" data-delta="-1">−</button>' +
            (cat.allowNegative
              ? '<input type="text" inputmode="text" pattern="-?[0-9]*" class="val-input" value="' + val + '">'
              : '<input type="text" inputmode="numeric" pattern="[0-9]*" class="val-input" value="' + val + '">') +
            '<button type="button" class="plus" data-delta="1" style="background:' + cat.color + '">+</button>' +
          "</span>";
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });

    renderTotalsRow();
  }

  function renderTotalsRow() {
    var totalRow = $("#sheet-total-row");
    totalRow.innerHTML = '<td class="cat-col">Total</td>';
    var best = null;
    state.sheet.forEach(function (entry) {
      var t = total(entry);
      if (best === null || t > best.total) best = { name: entry.playerName, total: t };
      var td = el("td");
      td.innerHTML = '<span class="total-value">' + t + "</span>";
      totalRow.appendChild(td);
    });
    var leadingText = $("#leading-text");
    if (best && best.total > 0) {
      leadingText.textContent = "Leading: " + best.name + " · " + best.total;
    } else {
      var firstName = state.sheet.length ? state.sheet[0].playerName : "—";
      leadingText.textContent = "Leading: " + firstName + " · 0";
    }
  }

  function allowsNegative(key) {
    return CATEGORIES.some(function (c) { return c.key === key && c.allowNegative; });
  }

  function onSheetTableClick(e) {
    var plusMinus = e.target.closest("button.plus, button.minus");
    if (plusMinus) {
      var stepper = plusMinus.closest(".stepper");
      var idx = Number(stepper.getAttribute("data-idx"));
      var key = stepper.getAttribute("data-key");
      var delta = Number(plusMinus.getAttribute("data-delta"));
      var entry = state.sheet[idx];
      var next = (Number(entry.scores[key]) || 0) + delta;
      if (next < 0 && !allowsNegative(key)) next = 0;
      entry.scores[key] = next;
      stepper.querySelector(".val-input").value = next;
      renderTotalsRow();
    }
  }

  function onSheetTableFocusIn(e) {
    var input = e.target.closest(".val-input");
    if (!input) return;
    input.dataset.prevValue = input.value;
    setTimeout(function () { input.select(); }, 0);
  }

  function onSheetTableFocusOut(e) {
    var input = e.target.closest(".val-input");
    if (!input) return;
    var stepper = input.closest(".stepper");
    var idx = Number(stepper.getAttribute("data-idx"));
    var key = stepper.getAttribute("data-key");
    var prev = Number(input.dataset.prevValue) || 0;
    var raw = input.value.trim();
    var next;
    if (raw === "") {
      next = prev;
    } else {
      var parsed = parseInt(raw, 10);
      if (!Number.isFinite(parsed)) next = prev;
      else next = allowsNegative(key) ? parsed : Math.max(0, parsed);
    }
    state.sheet[idx].scores[key] = next;
    input.value = next;
    renderTotalsRow();
  }

  function onSheetTableKeydown(e) {
    if (e.key === "Enter" && e.target.classList.contains("val-input")) {
      e.target.blur();
    }
  }

  function onSheetTableChange(e) {
    var t = e.target;
    if (t.matches(".player-name-select")) {
      var idx = Number(t.getAttribute("data-idx"));
      var opt = t.options[t.selectedIndex];
      state.sheet[idx].playerId = opt.value || null;
      state.sheet[idx].playerName = opt.value ? opt.textContent : ("Player " + (idx + 1));
      renderTotalsRow();
    } else if (t.matches(".player-wonder-select")) {
      var idx2 = Number(t.getAttribute("data-idx"));
      state.sheet[idx2].wonder = t.value;
    }
  }

  function resetSheet(opts) {
    var keepPlayers = !opts || opts.keepPlayers !== false;
    if (keepPlayers) {
      state.sheet.forEach(function (entry) {
        CATEGORIES.forEach(function (c) { entry.scores[c.key] = 0; });
      });
      ensureSheetLength(state.playerCount);
    } else {
      state.sheet = [];
      ensureSheetLength(state.playerCount);
    }
    renderSheetTable();
  }

  function saveGame() {
    var entries = state.sheet.map(function (entry) {
      return {
        playerId: entry.playerId,
        playerName: entry.playerName,
        wonder: entry.wonder,
        scores: entry.scores
      };
    });
    var btn = $("#btn-save-game");
    btn.disabled = true;
    btn.textContent = "Saving…";

    if (state.editingGameId) {
      var editId = state.editingGameId;
      api("/api/games?id=" + encodeURIComponent(editId), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: entries })
      }).then(function (game) {
        state.games = state.games.map(function (g) { return g.id === editId ? game : g; });
        endEditGame();
        toast("Game updated");
        openGameDetail(editId);
      }).catch(function (err) {
        toast(err.message || "Could not update game");
      }).finally(function () {
        btn.disabled = false;
        applyEditModeUi();
      });
      return;
    }

    api("/api/games", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entries: entries })
    }).then(function (game) {
      state.games.push(game);
      showWinCelebration(game);
    }).catch(function (err) {
      toast(err.message || "Could not save game");
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = "Save Game";
    });
  }

  // ---------------- Editing saved games ----------------

  function cloneSheet(sheet) {
    return sheet.map(function (e) {
      return {
        playerId: e.playerId,
        playerName: e.playerName,
        wonder: e.wonder,
        scores: Object.assign({}, e.scores)
      };
    });
  }

  function startEditGame(gameId) {
    var game = state.games.filter(function (g) { return g.id === gameId; })[0];
    if (!game) return;
    // Keep whatever was on the sheet so it comes back after editing.
    if (!state.editingGameId) {
      state.sheetBeforeEdit = { sheet: cloneSheet(state.sheet), playerCount: state.playerCount };
    }
    state.editingGameId = gameId;
    state.sheet = game.entries.map(function (e) {
      var scores = {};
      CATEGORIES.forEach(function (c) { scores[c.key] = Number(e.scores && e.scores[c.key]) || 0; });
      return { playerId: e.playerId || null, playerName: e.playerName, wonder: e.wonder || "", scores: scores };
    });
    state.playerCount = Math.min(7, Math.max(2, game.entries.length));
    applyEditModeUi();
    renderPlayerCountPills();
    renderSheetTable();
    show("sheet");
  }

  function endEditGame() {
    state.editingGameId = null;
    var snap = state.sheetBeforeEdit;
    state.sheetBeforeEdit = null;
    if (snap) {
      state.sheet = snap.sheet;
      state.playerCount = snap.playerCount;
    }
    applyEditModeUi();
    renderPlayerCountPills();
    renderSheetTable();
  }

  function applyEditModeUi() {
    var editing = !!state.editingGameId;
    var subtitle = $("#sheet-subtitle");
    if (editing) {
      var game = state.games.filter(function (g) { return g.id === state.editingGameId; })[0];
      var d = game ? new Date(game.ts) : null;
      var dStr = d && !isNaN(d.getTime()) ? d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) : "a saved game";
      subtitle.textContent = "Editing game from " + dStr;
    } else {
      subtitle.textContent = "Score the table, see who's leading";
    }
    $("#btn-save-game").textContent = editing ? "Save Changes" : "Save Game";
    $("#btn-cancel-edit").classList.toggle("is-hidden", !editing);
    $("#sheet-table").classList.toggle("is-editing", editing);
  }

  // ---------------- Win celebration ----------------

  var winDismissTimer = null;

  function showWinCelebration(game) {
    var winnerEntry = game.entries.filter(function (e) { return e.playerName === game.winnerName; })[0];
    var score = winnerEntry ? winnerEntry.total : 0;

    $("#win-name").textContent = game.winnerName;
    $("#win-score").textContent = score + (score === 1 ? " point" : " points");

    buildConfetti();

    var overlay = $("#win-overlay");
    overlay.classList.remove("is-hidden");

    clearTimeout(winDismissTimer);
    winDismissTimer = setTimeout(dismissWinCelebration, 3200);
  }

  function buildConfetti() {
    var wrap = $("#confetti-wrap");
    wrap.innerHTML = "";
    var colors = CATEGORIES.map(function (c) { return c.color; }).concat(["#e0b25c", "#f0cf8e"]);
    for (var i = 0; i < 32; i++) {
      var piece = el("span", "confetti-piece");
      var color = colors[i % colors.length];
      var left = Math.random() * 100;
      var duration = 1.6 + Math.random() * 1.2;
      var delay = Math.random() * 0.5;
      var size = 6 + Math.random() * 6;
      piece.style.left = left + "%";
      piece.style.background = color;
      piece.style.width = size + "px";
      piece.style.height = (size * 1.6) + "px";
      piece.style.borderRadius = Math.random() > 0.5 ? "50%" : "2px";
      piece.style.animationDuration = duration + "s";
      piece.style.animationDelay = delay + "s";
      wrap.appendChild(piece);
    }
  }

  function dismissWinCelebration() {
    clearTimeout(winDismissTimer);
    var overlay = $("#win-overlay");
    if (overlay.classList.contains("is-hidden")) return;
    overlay.classList.add("is-hidden");
    resetSheet();
  }

  // ---------------- Confirm modal ----------------

  var confirmModalAction = null;

  function openConfirmModal(title, text, onConfirm) {
    $("#confirm-modal-title").textContent = title;
    $("#confirm-modal-text").textContent = text;
    confirmModalAction = onConfirm;
    $("#confirm-modal").classList.remove("is-hidden");
  }

  function closeConfirmModal() {
    $("#confirm-modal").classList.add("is-hidden");
    confirmModalAction = null;
  }

  // ---------------- Player profiles ----------------

  function renderPlayerGrid() {
    var grid = $("#player-grid");
    var emptyNote = $("#players-empty-note");
    grid.innerHTML = "";
    if (!state.players.length) {
      emptyNote.classList.remove("is-hidden");
      return;
    }
    emptyNote.classList.add("is-hidden");
    state.players.forEach(function (p) {
      var card = el("div", "player-card");
      card.innerHTML =
        '<span class="player-card__icon">' +
          '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>' +
        "</span>" +
        '<span class="player-card__name">' + escapeHtml(p.name) + "</span>" +
        '<button class="player-card__delete" type="button" aria-label="Remove ' + escapeHtml(p.name) + '">' +
          '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>' +
        "</button>";
      card.querySelector(".player-card__delete").addEventListener("click", function (e) {
        e.stopPropagation();
        deletePlayer(p.id);
      });
      card.addEventListener("click", function () {
        openPlayerDetail(p.name, "players");
      });
      grid.appendChild(card);
    });
  }

  function addPlayer() {
    var input = $("#new-player-name");
    var name = input.value.trim();
    if (!name) return;
    api("/api/players", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name })
    }).then(function (player) {
      state.players.push(player);
      input.value = "";
      renderPlayerGrid();
      renderSheetTable();
      toast(player.name + " added");
    }).catch(function (err) {
      toast(err.message || "Could not add player");
    });
  }

  function deletePlayer(id) {
    api("/api/players?id=" + encodeURIComponent(id), { method: "DELETE" }).then(function () {
      state.players = state.players.filter(function (p) { return p.id !== id; });
      state.sheet.forEach(function (entry) {
        if (entry.playerId === id) {
          entry.playerId = null;
        }
      });
      renderPlayerGrid();
      renderSheetTable();
      toast("Player removed");
    }).catch(function (err) {
      toast(err.message || "Could not remove player");
    });
  }

  // ---------------- Global rankings ----------------

  function computeRankings() {
    var byName = {};
    state.games.forEach(function (g) {
      g.entries.forEach(function (e) {
        var key = e.playerName;
        if (!byName[key]) byName[key] = { name: key, wins: 0, best: 0, games: 0 };
        byName[key].games += 1;
        if (e.total > byName[key].best) byName[key].best = e.total;
        if (e.playerName === g.winnerName) byName[key].wins += 1;
      });
    });
    return Object.keys(byName).map(function (k) { return byName[k]; }).sort(function (a, b) {
      if (b.wins !== a.wins) return b.wins - a.wins;
      return b.best - a.best;
    });
  }

  function renderRankings() {
    var list = $("#rankings-list");
    var empty = $("#rankings-empty");
    var ranks = computeRankings();
    if (!state.games.length) {
      empty.classList.remove("is-hidden");
      list.innerHTML = "";
      return;
    }
    empty.classList.add("is-hidden");
    list.innerHTML = "";
    ranks.forEach(function (r, i) {
      var card = el("div", "rank-card" + (i === 0 ? " rank-card--1" : ""));
      card.innerHTML =
        '<span class="rank-num">' + (i + 1) + "</span>" +
        '<span class="rank-info">' +
          '<p class="rank-name">' + escapeHtml(r.name) + "</p>" +
          '<p class="rank-meta">' + r.games + " game" + (r.games === 1 ? "" : "s") + " played</p>" +
        "</span>" +
        '<span class="rank-stats">' +
          '<div class="rank-wins">' + r.wins + " win" + (r.wins === 1 ? "" : "s") + "</div>" +
          '<div class="rank-best">best ' + r.best + "</div>" +
        "</span>";
      card.addEventListener("click", function () {
        openPlayerDetail(r.name, "rankings");
      });
      list.appendChild(card);
    });
  }

  // ---------------- Stats helpers ----------------

  function gamesByDate() {
    return state.games.slice().sort(function (a, b) {
      return (new Date(a.ts).getTime() || 0) - (new Date(b.ts).getTime() || 0);
    });
  }

  function treasuryOf(e) { return Number(e.scores && e.scores.treasury) || 0; }

  // Finishing places for one game: same ordering the server uses to pick the winner.
  function rankedEntries(game) {
    var arr = game.entries.slice().sort(function (a, b) {
      if (b.total !== a.total) return b.total - a.total;
      return treasuryOf(b) - treasuryOf(a);
    });
    // Make sure the recorded winner is always shown 1st.
    var wi = -1;
    arr.forEach(function (e, i) { if (wi === -1 && e.playerName === game.winnerName) wi = i; });
    if (wi > 0) arr.unshift(arr.splice(wi, 1)[0]);
    return arr;
  }

  function placeOf(game, name) {
    var ranked = rankedEntries(game);
    for (var i = 0; i < ranked.length; i++) {
      if (ranked[i].playerName === name) return i + 1;
    }
    return null;
  }

  function winMargin(game) {
    var r = rankedEntries(game);
    return r.length > 1 ? r[0].total - r[1].total : null;
  }

  function mean(arr) {
    if (!arr.length) return 0;
    return arr.reduce(function (a, b) { return a + b; }, 0) / arr.length;
  }

  function signed(n, dp) {
    var v = n.toFixed(dp === undefined ? 1 : dp);
    if (Number(v) > 0) return "+" + v;
    if (Number(v) < 0) return "−" + v.slice(1);
    return v;
  }

  function ordinal(n) {
    var s = ["th", "st", "nd", "rd"], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  function shortDate(ts) {
    var d = new Date(ts);
    return isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  function hbarRow(label, pct, color, valueText, wide, wideLabel) {
    return '<div class="hbar-row">' +
      '<span class="hbar-label' + (wideLabel ? " hbar-label--wide" : "") + '">' + label + "</span>" +
      '<span class="hbar-track"><span class="hbar-fill" style="width:' + Math.max(4, Math.min(100, pct)) + "%;background:" + color + '"></span></span>' +
      '<span class="hbar-value' + (wide ? " hbar-value--wide" : "") + '">' + valueText + "</span>" +
    "</div>";
  }

  // Bar that grows right for positive values and left for negative ones.
  function dbarRow(label, value, maxAbs, color) {
    var half = maxAbs > 0 ? Math.min(50, (Math.abs(value) / maxAbs) * 50) : 0;
    var side = value >= 0 ? "left:50%" : "right:50%";
    var fillColor = value >= 0 ? color : "#8b81ad";
    return '<div class="hbar-row">' +
      '<span class="hbar-label">' + label + "</span>" +
      '<span class="dbar-track"><span class="dbar-fill" style="' + side + ";width:" + half + "%;background:" + fillColor + '"></span></span>' +
      '<span class="hbar-value hbar-value--wide">' + signed(value) + "</span>" +
    "</div>";
  }

  function chartCard(title, note, inner) {
    var card = el("div", "chart-card");
    card.innerHTML = '<p class="chart-card__title">' + title + "</p>" +
      (note ? '<p class="chart-card__note">' + note + "</p>" : "") + inner;
    return card;
  }

  // ---------------- Player detail ----------------

  function entriesForPlayer(name) {
    var list = [];
    state.games.forEach(function (g) {
      var e = g.entries.filter(function (x) { return x.playerName === name; })[0];
      if (e) list.push({ game: g, entry: e });
    });
    return list;
  }

  function factRow(icon, label, value) {
    return '<div class="fact-row"><span class="fact-row__icon">' + icon + '</span>' +
      '<span class="fact-row__body"><p class="fact-row__label">' + label + '</p>' +
      '<p class="fact-row__value">' + value + "</p></span></div>";
  }

  function renderPlayerDetail(name) {
    var content = $("#player-detail-content");
    var empty = $("#player-detail-empty");
    $("#player-detail-title").textContent = name || "Player";

    var rows = entriesForPlayer(name);
    if (!rows.length) {
      empty.classList.remove("is-hidden");
      content.innerHTML = "";
      $("#player-detail-subtitle").textContent = "No games yet";
      return;
    }
    empty.classList.add("is-hidden");

    var gamesPlayed = rows.length;
    var wins = rows.filter(function (r) { return r.game.winnerName === name; }).length;
    var winRate = Math.round((wins / gamesPlayed) * 100);
    var totals = rows.map(function (r) { return r.entry.total; });
    var bestScore = Math.max.apply(null, totals);
    var avgScore = totals.reduce(function (a, b) { return a + b; }, 0) / gamesPlayed;

    $("#player-detail-subtitle").textContent =
      gamesPlayed + " game" + (gamesPlayed === 1 ? "" : "s") + " played · " + winRate + "% win rate";

    var catAverages = CATEGORIES.map(function (c) {
      var sum = rows.reduce(function (s, r) { return s + (Number(r.entry.scores[c.key]) || 0); }, 0);
      return { cat: c, avg: sum / gamesPlayed };
    });
    var maxCatAvg = Math.max.apply(null, catAverages.map(function (c) { return c.avg; })) || 1;

    var wonderStats = {};
    rows.forEach(function (r) {
      var w = r.entry.wonder || "—";
      if (!wonderStats[w]) wonderStats[w] = { wonder: w, plays: 0, wins: 0 };
      wonderStats[w].plays += 1;
      if (r.game.winnerName === name) wonderStats[w].wins += 1;
    });
    var wonderList = Object.keys(wonderStats).map(function (k) { return wonderStats[k]; });
    var favoriteWonder = wonderList.slice().sort(function (a, b) { return b.plays - a.plays; })[0];
    var bestWonder = wonderList.slice().sort(function (a, b) {
      if (b.wins !== a.wins) return b.wins - a.wins;
      return b.plays - a.plays;
    })[0];

    var longestStreak = 0, currentRun = 0;
    rows.forEach(function (r) {
      if (r.game.winnerName === name) {
        currentRun += 1;
        if (currentRun > longestStreak) longestStreak = currentRun;
      } else {
        currentRun = 0;
      }
    });
    var activeStreak = 0;
    for (var i = rows.length - 1; i >= 0; i--) {
      if (rows[i].game.winnerName === name) activeStreak += 1;
      else break;
    }

    var bestRow = rows.slice().sort(function (a, b) { return b.entry.total - a.entry.total; })[0];
    var bestDate = new Date(bestRow.game.ts);
    var bestDateStr = isNaN(bestDate.getTime()) ? "" : bestDate.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

    content.innerHTML = "";

    var tiles = el("div", "stat-tiles");
    tiles.appendChild(statTile("Games Played", String(gamesPlayed), ""));
    tiles.appendChild(statTile("Wins", String(wins), winRate + "% win rate"));
    tiles.appendChild(statTile("Best Score", String(bestScore), ""));
    tiles.appendChild(statTile("Avg. Score", avgScore.toFixed(1), "per game"));
    content.appendChild(tiles);

    var catCard = el("div", "chart-card");
    var catBars = catAverages.map(function (c) {
      return '<div class="hbar-row">' +
        '<span class="hbar-label">' + c.cat.label + "</span>" +
        '<span class="hbar-track"><span class="hbar-fill" style="width:' + Math.max(4, (c.avg / maxCatAvg) * 100) + "%;background:" + c.cat.color + '"></span></span>' +
        '<span class="hbar-value">' + c.avg.toFixed(1) + "</span>" +
      "</div>";
    }).join("");
    catCard.innerHTML = '<p class="chart-card__title">Average Score by Category</p>' + catBars;
    content.appendChild(catCard);

    var sparkCard = el("div", "chart-card");
    sparkCard.innerHTML = '<p class="chart-card__title">Score Trend</p><div class="sparkline-wrap"></div>';
    sparkCard.querySelector(".sparkline-wrap").appendChild(buildSparkline(totals));
    content.appendChild(sparkCard);

    var factCard = el("div", "chart-card");
    var facts = [];
    facts.push(factRow("🏛️", "Favourite Wonder", favoriteWonder ? escapeHtml(favoriteWonder.wonder) + " · " + favoriteWonder.plays + " play" + (favoriteWonder.plays === 1 ? "" : "s") : "—"));
    facts.push(factRow("👑", "Best Wonder", bestWonder && bestWonder.wins > 0 ? escapeHtml(bestWonder.wonder) + " · " + bestWonder.wins + " win" + (bestWonder.wins === 1 ? "" : "s") : "No wins yet"));
    var streakValue = activeStreak >= 2 ? activeStreak : longestStreak;
    facts.push(factRow("🔥", activeStreak >= 2 ? "Current Win Streak" : "Longest Win Streak", streakValue + " game" + (streakValue === 1 ? "" : "s") + " in a row"));
    facts.push(factRow("⭐", "Best Game Ever", bestRow.entry.total + " points with " + escapeHtml(bestRow.entry.wonder || "—") + (bestDateStr ? " · " + bestDateStr : "")));
    factCard.innerHTML = '<p class="chart-card__title">Fun Facts</p><div class="fact-list">' + facts.join("") + "</div>";
    content.appendChild(factCard);

    renderPlayerExtraStats(name, rows, content);
  }

  function renderPlayerExtraStats(name, rows, content) {
    var orderedRows = rows.slice().sort(function (a, b) {
      return (new Date(a.game.ts).getTime() || 0) - (new Date(b.game.ts).getTime() || 0);
    });
    var places = orderedRows.map(function (r) { return placeOf(r.game, name); });
    var avgPlace = mean(places);
    var podiums = places.filter(function (p) { return p <= 3; }).length;
    var totals = orderedRows.map(function (r) { return r.entry.total; });
    var overallAvg = mean(totals);

    // Extra tiles go into the existing tile grid.
    var tiles = content.querySelector(".stat-tiles");
    tiles.appendChild(statTile("Avg. Finish", ordinal(Math.round(avgPlace)), avgPlace.toFixed(1) + " on average"));
    tiles.appendChild(statTile("Podiums", String(podiums), Math.round((podiums / rows.length) * 100) + "% top-3 finishes"));

    // Recent form: last 5 games.
    var recent = orderedRows.slice(-5);
    var recentTotals = recent.map(function (r) { return r.entry.total; });
    var recentAvg = mean(recentTotals);
    var chips = recent.map(function (r) {
      var p = placeOf(r.game, name);
      return '<button type="button" class="form-chip' + (p === 1 ? " form-chip--win" : "") + '" data-game-id="' + escapeHtml(r.game.id) + '">' +
        ordinal(p) + '<span class="form-chip__score">' + r.entry.total + "</span></button>";
    }).join("");
    var formNote = rows.length > recent.length
      ? "Last " + recent.length + " games average " + recentAvg.toFixed(1) + " pts (" + signed(recentAvg - overallAvg) + " vs overall)"
      : "Oldest to newest. Tap a game to open it.";
    var formCard = chartCard("Recent Form", formNote, '<div class="form-row">' + chips + "</div>");
    formCard.querySelectorAll(".form-chip").forEach(function (b) {
      b.addEventListener("click", function () { openGameDetail(b.getAttribute("data-game-id")); });
    });
    content.appendChild(formCard);

    // Strengths: player's category average minus the whole group's.
    var allEntries = [];
    state.games.forEach(function (g) { g.entries.forEach(function (e) { allEntries.push(e); }); });
    var diffs = CATEGORIES.map(function (c) {
      var mine = mean(rows.map(function (r) { return Number(r.entry.scores[c.key]) || 0; }));
      var group = mean(allEntries.map(function (e) { return Number(e.scores[c.key]) || 0; }));
      return { cat: c, diff: mine - group };
    }).sort(function (a, b) { return b.diff - a.diff; });
    var maxAbs = Math.max.apply(null, diffs.map(function (d) { return Math.abs(d.diff); })) || 1;
    content.appendChild(chartCard(
      "Strengths vs the Group",
      "Points per game above or below the group average",
      diffs.map(function (d) { return dbarRow(d.cat.label, d.diff, maxAbs, d.cat.color); }).join("")
    ));

    // Head-to-head: finished above / below each opponent in shared games.
    var h2h = {};
    var lostTo = {};
    var beat = {};
    rows.forEach(function (r) {
      var myPlace = placeOf(r.game, name);
      r.game.entries.forEach(function (o) {
        if (o.playerName === name) return;
        var op = placeOf(r.game, o.playerName);
        if (!h2h[o.playerName]) h2h[o.playerName] = { name: o.playerName, w: 0, l: 0 };
        if (myPlace < op) { h2h[o.playerName].w += 1; beat[o.playerName] = (beat[o.playerName] || 0) + 1; }
        else { h2h[o.playerName].l += 1; }
      });
      if (r.game.winnerName !== name) lostTo[r.game.winnerName] = (lostTo[r.game.winnerName] || 0) + 1;
    });
    var h2hList = Object.keys(h2h).map(function (k) { return h2h[k]; })
      .sort(function (a, b) { return (b.w + b.l) - (a.w + a.l) || b.w - a.w; });
    if (h2hList.length) {
      content.appendChild(chartCard(
        "Head-to-Head",
        "Games where " + escapeHtml(name) + " finished above vs below each opponent",
        h2hList.map(function (o) {
          var pct = (o.w / (o.w + o.l)) * 100;
          var color = pct >= 50 ? "#4ade80" : "#e0625c";
          return hbarRow(escapeHtml(o.name), pct, color, o.w + "–" + o.l, true);
        }).join("")
      ));
    }

    var facts = [];
    var nemesis = Object.keys(lostTo).sort(function (a, b) { return lostTo[b] - lostTo[a]; })[0];
    facts.push(factRow("😈", "Nemesis", nemesis ? escapeHtml(nemesis) + " · won " + lostTo[nemesis] + " of your losses" : "Nobody has beaten you yet"));
    var victim = Object.keys(beat).sort(function (a, b) { return beat[b] - beat[a]; })[0];
    facts.push(factRow("🎯", "Favourite Victim", victim ? escapeHtml(victim) + " · finished above them " + beat[victim] + " time" + (beat[victim] === 1 ? "" : "s") : "—"));
    facts.push(factRow("💪", "Signature Category", diffs[0].cat.label + " · " + signed(diffs[0].diff) + " vs group"));
    facts.push(factRow("🩹", "Weakest Category", diffs[diffs.length - 1].cat.label + " · " + signed(diffs[diffs.length - 1].diff) + " vs group"));
    var worstRow = orderedRows.slice().sort(function (a, b) { return a.entry.total - b.entry.total; })[0];
    facts.push(factRow("🥶", "Lowest Score", worstRow.entry.total + " points with " + escapeHtml(worstRow.entry.wonder || "—") + (shortDate(worstRow.game.ts) ? " · " + shortDate(worstRow.game.ts) : "")));
    content.appendChild(chartCard("Rivalries & Records", "", '<div class="fact-list">' + facts.join("") + "</div>"));
  }

  // ---------------- Trends ----------------

  function renderTrends() {
    var content = $("#trends-content");
    var empty = $("#trends-empty");
    if (!state.games.length) {
      empty.classList.remove("is-hidden");
      content.innerHTML = "";
      return;
    }
    empty.classList.add("is-hidden");

    var allEntries = [];
    state.games.forEach(function (g) { g.entries.forEach(function (e) { allEntries.push(e); }); });

    var totalGames = state.games.length;
    var avgTotal = allEntries.reduce(function (s, e) { return s + e.total; }, 0) / allEntries.length;
    var highest = allEntries.reduce(function (m, e) { return e.total > m.total ? e : m; }, allEntries[0]);

    var wonderCounts = {};
    allEntries.forEach(function (e) {
      wonderCounts[e.wonder] = (wonderCounts[e.wonder] || 0) + 1;
    });
    var wonderWins = {};
    state.games.forEach(function (g) {
      var winnerEntry = g.entries.filter(function (e) { return e.playerName === g.winnerName; })[0];
      if (winnerEntry) wonderWins[winnerEntry.wonder] = (wonderWins[winnerEntry.wonder] || 0) + 1;
    });

    var catAverages = CATEGORIES.map(function (c) {
      var sum = allEntries.reduce(function (s, e) { return s + (Number(e.scores[c.key]) || 0); }, 0);
      return { cat: c, avg: sum / allEntries.length };
    });
    var maxCatAvg = Math.max.apply(null, catAverages.map(function (c) { return c.avg; })) || 1;

    var topWonders = Object.keys(wonderCounts).map(function (w) {
      return { wonder: w, plays: wonderCounts[w], wins: wonderWins[w] || 0 };
    }).sort(function (a, b) { return b.plays - a.plays; }).slice(0, 6);
    var maxWonderPlays = Math.max.apply(null, topWonders.map(function (w) { return w.plays; })) || 1;

    var winningScores = state.games.map(function (g) {
      var w = g.entries.filter(function (e) { return e.playerName === g.winnerName; })[0];
      return w ? w.total : 0;
    });

    content.innerHTML = "";

    var tiles = el("div", "stat-tiles");
    tiles.appendChild(statTile("Games Recorded", String(totalGames), ""));
    tiles.appendChild(statTile("Avg. Score", Math.round(avgTotal), "per player, per game"));
    tiles.appendChild(statTile("Highest Score", String(highest.total), escapeHtml(highest.playerName)));
    tiles.appendChild(statTile("Top Wonder", topWonders[0] ? topWonders[0].wonder : "—", topWonders[0] ? topWonders[0].plays + " plays" : ""));
    content.appendChild(tiles);

    var catCard = el("div", "chart-card");
    var catBars = catAverages.map(function (c) {
      return '<div class="hbar-row">' +
        '<span class="hbar-label">' + c.cat.label + "</span>" +
        '<span class="hbar-track"><span class="hbar-fill" style="width:' + Math.max(4, (c.avg / maxCatAvg) * 100) + "%;background:" + c.cat.color + '"></span></span>' +
        '<span class="hbar-value">' + c.avg.toFixed(1) + "</span>" +
      "</div>";
    }).join("");
    catCard.innerHTML = '<p class="chart-card__title">Average Score by Category</p>' + catBars;
    content.appendChild(catCard);

    var wonderCard = el("div", "chart-card");
    var wonderBars = topWonders.map(function (w) {
      return '<div class="hbar-row">' +
        '<span class="hbar-label">' + escapeHtml(w.wonder) + "</span>" +
        '<span class="hbar-track"><span class="hbar-fill" style="width:' + Math.max(4, (w.plays / maxWonderPlays) * 100) + '%;background:#e0b25c"></span></span>' +
        '<span class="hbar-value">' + w.plays + "</span>" +
      "</div>";
    }).join("");
    wonderCard.innerHTML = '<p class="chart-card__title">Most-Played Wonders</p>' + wonderBars;
    content.appendChild(wonderCard);

    var sparkCard = el("div", "chart-card");
    sparkCard.innerHTML = '<p class="chart-card__title">Winning Score Trend</p><div class="sparkline-wrap"></div>';
    sparkCard.querySelector(".sparkline-wrap").appendChild(buildSparkline(winningScores));
    content.appendChild(sparkCard);

    renderTrendsExtraStats(content, allEntries);
  }

  function renderTrendsExtraStats(content, allEntries) {
    var games = gamesByDate();

    // Extra tiles.
    var winners = games.map(function (g) { return rankedEntries(g)[0]; });
    var margins = games.map(winMargin).filter(function (m) { return m !== null; });
    var tiles = content.querySelector(".stat-tiles");
    tiles.appendChild(statTile("Avg. Winning Score", mean(winners.map(function (w) { return w.total; })).toFixed(1), "points"));
    tiles.appendChild(statTile("Avg. Win Margin", margins.length ? mean(margins).toFixed(1) : "—", "points ahead of 2nd"));

    // What wins games: winners' category average minus everyone else's.
    var losers = [];
    games.forEach(function (g) { rankedEntries(g).slice(1).forEach(function (e) { losers.push(e); }); });
    if (losers.length) {
      var diffs = CATEGORIES.map(function (c) {
        var w = mean(winners.map(function (e) { return Number(e.scores[c.key]) || 0; }));
        var l = mean(losers.map(function (e) { return Number(e.scores[c.key]) || 0; }));
        return { cat: c, diff: w - l };
      }).sort(function (a, b) { return b.diff - a.diff; });
      var maxAbs = Math.max.apply(null, diffs.map(function (d) { return Math.abs(d.diff); })) || 1;
      content.appendChild(chartCard(
        "What Wins Games",
        "How many more points winners score in each category than everyone else",
        diffs.map(function (d) { return dbarRow(d.cat.label, d.diff, maxAbs, d.cat.color); }).join("")
      ));
    }

    // Wonder win rates.
    var wStats = {};
    games.forEach(function (g) {
      var winnerName = rankedEntries(g)[0].playerName;
      g.entries.forEach(function (e) {
        var w = e.wonder || "—";
        if (!wStats[w]) wStats[w] = { wonder: w, plays: 0, wins: 0 };
        wStats[w].plays += 1;
        if (e.playerName === winnerName) wStats[w].wins += 1;
      });
    });
    var wList = Object.keys(wStats).map(function (k) { return wStats[k]; })
      .sort(function (a, b) { return (b.wins / b.plays) - (a.wins / a.plays) || b.plays - a.plays; });
    content.appendChild(chartCard(
      "Wonder Win Rates",
      "Share of plays that ended in a win",
      wList.map(function (w) {
        var pct = (w.wins / w.plays) * 100;
        return hbarRow(escapeHtml(w.wonder), pct, "#4dd0e8", Math.round(pct) + "%", true, true);
      }).join("")
    ));

    // Average score by player count.
    var byCount = {};
    games.forEach(function (g) {
      var n = g.entries.length;
      if (!byCount[n]) byCount[n] = [];
      g.entries.forEach(function (e) { byCount[n].push(e.total); });
    });
    var counts = Object.keys(byCount).map(Number).sort(function (a, b) { return a - b; });
    if (counts.length > 1) {
      var countAvgs = counts.map(function (n) { return { n: n, avg: mean(byCount[n]), games: byCount[n].length / n }; });
      var maxCount = Math.max.apply(null, countAvgs.map(function (c) { return c.avg; })) || 1;
      content.appendChild(chartCard(
        "Avg. Score by Player Count",
        "",
        countAvgs.map(function (c) {
          return hbarRow(c.n + " players", (c.avg / maxCount) * 100, "#e0b25c", c.avg.toFixed(0), true);
        }).join("")
      ));
    }

    // Average score per game over time.
    if (games.length > 1) {
      var avgCard = chartCard("Average Score Trend", "Average score across the table, game by game", '<div class="sparkline-wrap"></div>');
      avgCard.querySelector(".sparkline-wrap").appendChild(buildSparkline(games.map(function (g) {
        return mean(g.entries.map(function (e) { return e.total; }));
      })));
      content.appendChild(avgCard);
    }

    // Records.
    var facts = [];
    var withMargin = games.filter(function (g) { return winMargin(g) !== null; });
    if (withMargin.length) {
      var closest = withMargin.slice().sort(function (a, b) { return winMargin(a) - winMargin(b); })[0];
      var blowout = withMargin.slice().sort(function (a, b) { return winMargin(b) - winMargin(a); })[0];
      var cm = winMargin(closest), bm = winMargin(blowout);
      var cmText = cm === 0 ? " won on the treasury tiebreak" : " won by " + cm + " point" + (cm === 1 ? "" : "s");
      facts.push(factRow("😬", "Closest Game", escapeHtml(closest.winnerName) + cmText + (shortDate(closest.ts) ? " · " + shortDate(closest.ts) : "")));
      facts.push(factRow("💥", "Biggest Blowout", escapeHtml(blowout.winnerName) + " won by " + bm + " point" + (bm === 1 ? "" : "s") + (shortDate(blowout.ts) ? " · " + shortDate(blowout.ts) : "")));
    }
    var lowest = allEntries.reduce(function (m, e) { return e.total < m.total ? e : m; }, allEntries[0]);
    facts.push(factRow("🥶", "Lowest Score", lowest.total + " · " + escapeHtml(lowest.playerName)));
    var worstMil = allEntries.reduce(function (m, e) {
      return (Number(e.scores.military) || 0) < (Number(m.scores.military) || 0) ? e : m;
    }, allEntries[0]);
    facts.push(factRow("🏳️", "Worst Military", (Number(worstMil.scores.military) || 0) + " · " + escapeHtml(worstMil.playerName)));
    CATEGORIES.forEach(function (c) {
      var top = allEntries.reduce(function (m, e) {
        return (Number(e.scores[c.key]) || 0) > (Number(m.scores[c.key]) || 0) ? e : m;
      }, allEntries[0]);
      facts.push(factRow('<span class="cat-dot" style="background:' + c.color + '"></span>', "Top " + c.label + " Score", (Number(top.scores[c.key]) || 0) + " · " + escapeHtml(top.playerName)));
    });
    content.appendChild(chartCard("Records", "", '<div class="fact-list">' + facts.join("") + "</div>"));
  }

  function statTile(label, value, sub) {
    var t = el("div", "stat-tile");
    t.innerHTML = '<p class="stat-tile__label">' + label + '</p><p class="stat-tile__value">' + value + "</p>" +
      (sub ? '<p class="stat-tile__sub">' + sub + "</p>" : "");
    return t;
  }

  function buildSparkline(values) {
    var w = 300, h = 90, pad = 10;
    var max = Math.max.apply(null, values) || 1;
    var min = Math.min.apply(null, values);
    var range = Math.max(1, max - min);
    var stepX = values.length > 1 ? (w - pad * 2) / (values.length - 1) : 0;
    var points = values.map(function (v, i) {
      var x = pad + i * stepX;
      var y = h - pad - ((v - min) / range) * (h - pad * 2);
      return [x, y];
    });
    var path = points.map(function (p, i) { return (i === 0 ? "M" : "L") + p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ");
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.setAttribute("width", String(w));
    svg.setAttribute("height", String(h));
    svg.setAttribute("preserveAspectRatio", "none");

    var polyline = document.createElementNS(ns, "path");
    polyline.setAttribute("d", path);
    polyline.setAttribute("fill", "none");
    polyline.setAttribute("stroke", "#e0b25c");
    polyline.setAttribute("stroke-width", "2.5");
    polyline.setAttribute("stroke-linecap", "round");
    polyline.setAttribute("stroke-linejoin", "round");
    svg.appendChild(polyline);

    points.forEach(function (p) {
      var c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", p[0]);
      c.setAttribute("cy", p[1]);
      c.setAttribute("r", "3.5");
      c.setAttribute("fill", "#1a1530");
      c.setAttribute("stroke", "#e0b25c");
      c.setAttribute("stroke-width", "2");
      svg.appendChild(c);
    });

    return svg;
  }

  // ---------------- History ----------------

  function renderHistory() {
    var list = $("#history-list");
    var empty = $("#history-empty");
    if (!state.games.length) {
      empty.classList.remove("is-hidden");
      list.innerHTML = "";
      return;
    }
    empty.classList.add("is-hidden");
    list.innerHTML = "";
    state.games.slice().reverse().forEach(function (g) {
      var card = el("div", "history-card");
      var date = new Date(g.ts);
      var dateStr = isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
      var scoresHtml = g.entries.map(function (e) {
        return '<span class="history-score"><strong>' + escapeHtml(e.playerName) + "</strong> " + e.total + "</span>";
      }).join("");
      card.innerHTML =
        '<div class="history-card__body">' +
          '<div class="history-card__top">' +
            '<span class="history-card__date">' + dateStr + " · " + g.playerCount + " players</span>" +
            '<span class="history-card__winner">🏆 ' + escapeHtml(g.winnerName) + "</span>" +
          "</div>" +
          '<div class="history-card__scores">' + scoresHtml + "</div>" +
        "</div>" +
        '<span class="history-card__chevron"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></span>' +
        '<button class="history-card__delete" type="button" aria-label="Delete this game">' +
          '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>' +
        "</button>";
      card.querySelector(".history-card__body").addEventListener("click", function () {
        openGameDetail(g.id);
      });
      card.querySelector(".history-card__chevron").addEventListener("click", function () {
        openGameDetail(g.id);
      });
      card.querySelector(".history-card__delete").addEventListener("click", function (e) {
        e.stopPropagation();
        openConfirmModal(
          "Delete this game?",
          "This can't be undone. Rankings, trends and player stats will update once it's removed.",
          function () { deleteGame(g.id, "history"); }
        );
      });
      list.appendChild(card);
    });
  }

  // ---------------- Game detail ----------------

  function renderGameDetail(gameId) {
    var game = state.games.filter(function (g) { return g.id === gameId; })[0];
    if (!game) {
      show("history");
      return;
    }

    var date = new Date(game.ts);
    var dateStr = isNaN(date.getTime()) ? "Game detail" : date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
    $("#game-detail-title").textContent = dateStr;
    $("#game-detail-subtitle").textContent = game.playerCount + " players · 🏆 " + game.winnerName;

    var headRow = $("#game-detail-head-row");
    headRow.innerHTML = '<th class="cat-col">Categories</th>';
    game.entries.forEach(function (e) {
      var th = el("th", "player-col-head" + (e.playerName === game.winnerName ? " is-winner" : ""));
      th.innerHTML =
        '<span class="detail-player-name">' + escapeHtml(e.playerName) + "</span>" +
        '<span class="detail-player-wonder">' + escapeHtml(e.wonder || "—") + "</span>";
      headRow.appendChild(th);
    });

    var body = $("#game-detail-body");
    body.innerHTML = "";
    CATEGORIES.forEach(function (cat) {
      var tr = el("tr", "cat-row");
      var labelTd = el("td", "cat-col");
      labelTd.innerHTML = '<span class="cat-label-cell"><span class="cat-dot" style="background:' + cat.color + '"></span>' + cat.label + "</span>";
      tr.appendChild(labelTd);
      game.entries.forEach(function (e) {
        var td = el("td");
        td.innerHTML = '<span class="detail-value">' + (Number(e.scores[cat.key]) || 0) + "</span>";
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });

    var totalRow = $("#game-detail-total-row");
    totalRow.innerHTML = '<td class="cat-col">Total</td>';
    game.entries.forEach(function (e) {
      var td = el("td");
      td.innerHTML = '<span class="total-value">' + e.total + "</span>";
      totalRow.appendChild(td);
    });
  }

  function deleteGame(id, origin) {
    api("/api/games?id=" + encodeURIComponent(id), { method: "DELETE" }).then(function () {
      state.games = state.games.filter(function (g) { return g.id !== id; });
      if (state.editingGameId === id) endEditGame();
      closeConfirmModal();
      toast("Game deleted");
      if (origin === "game-detail") {
        show("history");
      } else {
        renderHistory();
      }
    }).catch(function (err) {
      closeConfirmModal();
      toast(err.message || "Could not delete game");
    });
  }

  // ---------------- Wire up ----------------

  function init() {
    Promise.all([loadPlayers(), loadGames()]).then(function () {
      ensureSheetLength(state.playerCount);
      renderPlayerCountPills();
      renderSheetTable();
    });

    $("#sheet-table").addEventListener("click", onSheetTableClick);
    $("#sheet-table").addEventListener("change", onSheetTableChange);
    $("#sheet-table").addEventListener("focusin", onSheetTableFocusIn);
    $("#sheet-table").addEventListener("focusout", onSheetTableFocusOut);
    $("#sheet-table").addEventListener("keydown", onSheetTableKeydown);
    $("#btn-reset").addEventListener("click", function () {
      resetSheet();
      toast("Sheet reset");
    });
    $("#btn-save-game").addEventListener("click", saveGame);
    $("#btn-cancel-edit").addEventListener("click", function () {
      endEditGame();
      toast("Edit cancelled");
    });
    $("#btn-edit-game-detail").addEventListener("click", function () {
      startEditGame(state.selectedGameId);
    });
    $("#btn-home-icon").addEventListener("click", function () { show("sheet"); });

    $("#btn-history").addEventListener("click", function () { show("history"); });
    $("#btn-trends-shortcut").addEventListener("click", function () { show("trends"); });
    $("#btn-players-shortcut").addEventListener("click", function () { show("players"); });
    $("#btn-rankings-shortcut").addEventListener("click", function () { show("rankings"); });

    $all("[data-back]").forEach(function (b) { b.addEventListener("click", function () { show("sheet"); }); });
    $all(".btn-share").forEach(function (b) { b.addEventListener("click", shareApp); });
    $all("[data-goto]").forEach(function (b) { b.addEventListener("click", function () { show(b.getAttribute("data-goto")); }); });

    $("#btn-add-player").addEventListener("click", addPlayer);
    $("#new-player-name").addEventListener("keydown", function (e) {
      if (e.key === "Enter") addPlayer();
    });

    $("#btn-back-game-detail").addEventListener("click", function () { show("history"); });
    $("#btn-delete-game-detail").addEventListener("click", function () {
      openConfirmModal(
        "Delete this game?",
        "This can't be undone. Rankings, trends and player stats will update once it's removed.",
        function () { deleteGame(state.selectedGameId, "game-detail"); }
      );
    });
    $("#btn-back-player-detail").addEventListener("click", function () { show(state.playerDetailOrigin); });

    $("#confirm-modal-cancel").addEventListener("click", closeConfirmModal);
    $("#confirm-modal-confirm").addEventListener("click", function () {
      if (confirmModalAction) confirmModalAction();
    });

    $("#win-overlay").addEventListener("click", dismissWinCelebration);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
