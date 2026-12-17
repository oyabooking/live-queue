/* OYA — Chronomètre tatoueuse. Indépendant de la file, des dossiers et des e-mails. */
(() => {
    "use strict";

    const params = new URLSearchParams(location.search);
    const queueMain = document.getElementById("main");
    const dashboard = document.getElementById("dashboard");
    const detail = document.getElementById("detailPanel");

    // Ne jamais afficher le chronomètre sur les écrans clients.
    const queueMode = Boolean(queueMain && params.has("admin"));
    const documentsMode = Boolean(dashboard && detail);
    if ((!queueMode && !documentsMode) || document.getElementById("oya-chrono")) return;

    const KEY = "oya_chronometre_v1";
    const LIMIT = 30;
    const validTime = n => Number.isSafeInteger(n) && n > 0;
    let alarm = null;
    let storageError = false;

    const style = document.createElement("style");
    style.textContent = `
      #oya-chrono[hidden],#oya-chrono [hidden]{display:none!important}
      #oya-chrono{box-sizing:border-box;margin:16px 0;padding:20px;border:1px solid #444;border-radius:16px;background:#191919;color:#f5f2ec;text-align:center}
      #oya-chrono h2{color:#d4af37;font-size:19px;margin:0 0 8px;line-height:1.35}
      #oya-chrono .oya-chrono-time{font-size:clamp(34px,10vw,52px);font-weight:650;font-variant-numeric:tabular-nums;letter-spacing:.04em;line-height:1.2;color:#d4af37;margin:9px 0}
      #oya-chrono .oya-chrono-status,#oya-chrono .oya-chrono-note{font-size:14px;color:#c5c1b9;margin:6px 0 12px}
      #oya-chrono .oya-chrono-note{color:#ffb4a9}
      #oya-chrono button{display:block;width:100%;margin:12px 0 0;padding:14px 12px;border:0;border-radius:9px;background:#d4af37;color:#151515;font:inherit;font-weight:650;cursor:pointer}
      #oya-chrono button:disabled{opacity:.5;cursor:default}
      #oya-chrono details{margin-top:14px;text-align:left;border-top:1px solid #444;padding-top:12px;font-size:14px;color:#d7d2c9}
      #oya-chrono summary{cursor:pointer}
      #oya-chrono ul{margin:12px 0 0;padding:0;list-style:none}
      #oya-chrono li{padding:7px 0;border-bottom:1px solid #333;display:flex;justify-content:space-between;gap:12px}
      #oya-chrono li strong{font-variant-numeric:tabular-nums}
    `;
    document.head.append(style);

    const card = document.createElement("section");
    card.id = "oya-chrono";
    card.hidden = true;
    card.setAttribute("aria-label", "Chronomètre de tatouage");
    card.innerHTML = `
      <h2>Chronomètre</h2>
      <p class="oya-chrono-status" data-status role="status">Prêt à démarrer</p>
      <div class="oya-chrono-time" data-time>00:00:00</div>
      <p class="oya-chrono-note" data-error role="alert" hidden></p>
      <button type="button" data-toggle>Démarrer le tatouage</button>
      <details data-history hidden>
        <summary>Dernières durées</summary>
        <ul data-list></ul>
      </details>
    `;
    const anchor = queueMode ? queueMain : dashboard;
    anchor.before(card);
    const time = card.querySelector("[data-time]");
    const status = card.querySelector("[data-status]");
    const button = card.querySelector("[data-toggle]");
    const error = card.querySelector("[data-error]");
    const history = card.querySelector("[data-history]");
    const list = card.querySelector("[data-list]");

    function isAuthorized() {
        // Ces variables appartiennent aux scripts classiques déjà installés d'OYA.
        // On n'accorde aucun droit : on suit seulement leur affichage autorisé.
        if (queueMode) return typeof state !== "undefined" && Array.isArray(state?.admin)
            && !queueMain.querySelector("#login");
        return typeof authorized !== "undefined" && authorized === true
            && (!dashboard.hidden || !detail.hidden);
    }

    function read() {
        try {
            const raw = localStorage.getItem(KEY);
            if (!raw) return {start:null, history:[]};
            const data = JSON.parse(raw);
            if (!data || !Array.isArray(data.history) ||
                !(data.start === null || validTime(data.start))) throw new Error("format");
            const rows = data.history.filter(row => row && validTime(row.start)
                && validTime(row.end) && row.end >= row.start).slice(0, LIMIT);
            return {start:data.start, history:rows};
        } catch {
            storageError = true;
            return null;
        }
    }

    function write(value) {
        try {
            localStorage.setItem(KEY, JSON.stringify(value));
            storageError = false;
            return true;
        } catch {
            storageError = true;
            return false;
        }
    }

    function fmt(ms) {
        const sec = Math.max(0, Math.floor(ms / 1000));
        return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60]
            .map(n => String(n).padStart(2, "0")).join(":");
    }

    function stopTick() {
        if (alarm !== null) {
            clearInterval(alarm);
            alarm = null;
        }
    }

    function paintTime(data) {
        const latest = data.history[0];
        if (data.start !== null) {
            time.textContent = fmt(Date.now() - data.start);
            status.textContent = "Tatouage en cours";
            button.textContent = "Arrêter le chronomètre";
        } else {
            time.textContent = latest ? fmt(latest.end - latest.start) : "00:00:00";
            status.textContent = latest ? "Dernière durée enregistrée" : "Prêt à démarrer";
            button.textContent = "Démarrer le tatouage";
        }
    }

    function render() {
        const visible = isAuthorized();
        card.hidden = !visible;
        stopTick();
        if (!visible) return;

        storageError = false;
        const data = read();
        error.hidden = !storageError;
        error.textContent = storageError ? "Stockage local indisponible : le chronomètre ne peut pas conserver la durée." : "";
        button.disabled = !data || storageError;
        if (!data) return;
        paintTime(data);

        history.hidden = data.history.length === 0;
        list.replaceChildren();
        const dateFormat = new Intl.DateTimeFormat("fr-FR", {
            day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit"
        });
        for (const row of data.history.slice(0, LIMIT)) {
            const li = document.createElement("li");
            const left = document.createElement("span");
            const right = document.createElement("strong");
            left.textContent = dateFormat.format(new Date(row.start));
            right.textContent = fmt(row.end - row.start);
            li.append(left, right);
            list.append(li);
        }

        // L'affichage seul nécessite un intervalle. Rien ne tourne écran verrouillé.
        if (data.start !== null && !document.hidden) {
            alarm = setInterval(() => {
                if (!isAuthorized() || document.hidden) {stopTick();return;}
                time.textContent = fmt(Date.now() - data.start);
            }, 1000);
        }
    }

    function toggle() {
        if (!isAuthorized()) return;
        storageError = false;
        const data = read();
        if (!data) {render();return;}
        const now = Date.now();
        if (data.start !== null && now < data.start) {
            error.hidden = false;
            error.textContent = "L'heure de l'appareil a changé. Vérifie l'heure avant d'arrêter le chronomètre.";
            return;
        }
        const next = data.start === null
            ? {start:now,history:data.history}
            : {start:null,history:[{start:data.start,end:now},...data.history].slice(0,LIMIT)};
        if (!write(next)) {
            error.hidden = false;
            error.textContent = "La durée n'a pas été enregistrée. Réessaie.";
            return;
        }
        render();
    }

    button.addEventListener("click", toggle);
    const observer = new MutationObserver(render);
    if (queueMode) observer.observe(queueMain, {childList:true,subtree:true});
    else {
        observer.observe(dashboard, {attributes:true,attributeFilter:["hidden"]});
        observer.observe(detail, {attributes:true,attributeFilter:["hidden"]});
    }
    window.addEventListener("storage", event => {
        if (event.key === KEY || event.key === null) render();
    });
    document.addEventListener("visibilitychange", render);
    window.addEventListener("pagehide", stopTick);
    window.addEventListener("pageshow", render);
    render();
})();
