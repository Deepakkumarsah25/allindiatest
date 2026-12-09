/* Shared client helpers for Teacher Registered Students & Student Results pages */
(function (global) {
    function escHtml(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function fmtDateTime(d) {
        if (!d) return "—";
        try { return new Date(d).toLocaleString(); } catch { return String(d); }
    }

    function csvCell(v) {
        const s = String(v == null ? "" : v).replace(/"/g, '""');
        return `"${s}"`;
    }

    function downloadCsv(filename, headers, rows) {
        const lines = [headers.map(csvCell).join(",")];
        rows.forEach((r) => lines.push(r.map(csvCell).join(",")));
        const bom = "\uFEFF" + lines.join("\r\n");
        const blob = new Blob([bom], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }

    function mountIntoDynamicContent(wrapperId) {
        const dynamicContent = document.getElementById("dynamicContent");
        const tempContent = document.getElementById(wrapperId);
        if (dynamicContent && tempContent) {
            const container = tempContent.querySelector(".tests-container");
            if (container) {
                dynamicContent.innerHTML = "";
                dynamicContent.appendChild(container);
            }
            tempContent.remove();
        }
    }

    function connectDraftLiveStream(options) {
        const opts = options || {};
        const badgeEl = opts.badgeEl || document.getElementById("tdLiveBadge");
        const labelEl = opts.labelEl || document.getElementById("tdLiveLabel");
        const onUpdate = typeof opts.onUpdate === "function" ? opts.onUpdate : () => {};

        let es = null;
        let pollTimer = null;
        let debounceTimer = null;

        function setStatus(online) {
            if (badgeEl) badgeEl.classList.toggle("offline", !online);
            if (labelEl) labelEl.textContent = online ? "Live Auto-Sync" : "Reconnecting...";
        }

        function triggerUpdate(payload) {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                onUpdate(payload || { type: "poll" });
            }, 120);
        }

        function openStream() {
            if (typeof EventSource === "undefined") {
                setStatus(false);
                return;
            }
            if (es) {
                try { es.close(); } catch (_) {}
            }
            es = new EventSource("/National-Test-Series/api/teacher/draft-stream", { withCredentials: true });
            es.onopen = () => setStatus(true);
            es.addEventListener("draft_update", (ev) => {
                setStatus(true);
                let parsed = null;
                try { parsed = JSON.parse(ev.data || "{}"); } catch (_) {}
                triggerUpdate(parsed);
            });
            es.onerror = () => {
                setStatus(false);
            };
        }

        openStream();

        // Safety-net sync every 8s while visible & immediately on tab focus
        pollTimer = setInterval(() => {
            if (document.visibilityState === "visible") {
                onUpdate({ type: "poll" });
            }
        }, 8000);

        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") {
                if (!es || es.readyState === 2) openStream();
                onUpdate({ type: "focus" });
            }
        });

        window.addEventListener("beforeunload", () => {
            clearInterval(pollTimer);
            clearTimeout(debounceTimer);
            if (es) {
                try { es.close(); } catch (_) {}
            }
        });

        return {
            close: () => {
                clearInterval(pollTimer);
                if (es) { try { es.close(); } catch (_) {} }
            }
        };
    }

    global.TeacherDraftLive = {
        escHtml,
        fmtDateTime,
        downloadCsv,
        mountIntoDynamicContent,
        connectDraftLiveStream
    };
})(window);
