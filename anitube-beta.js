/* ДубльUA (formerly AniTube) for Lampa. Sources: AniTube, UAFilms, AnimeOn, UAflix, UA Serials, Eneyida, Klon UA, DoramaUA, AniLibria. Series page laid out like the UAKino plugin's.
   No provider scripts are executed. */
(function () {
    'use strict';
    var HOME = 'https://anitube.in.ua/';
    var API = 'https://anitube-lampa-proxy.netlify.app/.netlify/functions/anitube';
    var COMPONENT = 'anitube';
    var VERSION = '2.0.40';
    var WATCHED_PERCENT = 85;
    var PLAYLIST_AHEAD = 15, PLAYLIST_BEHIND = 3, NEIGHBOUR_GRACE = 2000, SEARCH_BUDGET = 5000;
    // uafix needs one page request per episode, so their window around the chosen episode is smaller.
    var UAFIX_AHEAD = 6, UAFIX_BEHIND = 1;
    var ANIMEON_AHEAD = 6, ANIMEON_BEHIND = 1;
    var DORAMA_AHEAD = 2, DORAMA_BEHIND = 0;

    function absolute(value, base) {
        try {
            var url = new URL(value, base);
            return url.protocol === 'https:' ? url.href : '';
        } catch (e) { return ''; }
    }
    function text(node) { return node ? (node.textContent || '').trim() : ''; }
    function list(root, selector) { return Array.prototype.slice.call(root.querySelectorAll(selector)); }
    function page(html) { return new DOMParser().parseFromString(html, 'text/html'); }
    function catalog(html) {
        var doc = page(html), cards = list(doc, '.news_2');
        if (!cards.length) cards = list(doc, '.short-in');
        if (!cards.length) cards = list(doc, 'article.story');
        var seen = {};
        return cards.map(function (card) {
            // AniTube serves different templates by client. On the mobile one (what Android Lampa receives) the card's first
            // link wraps the poster and the "Озв+Суб" badge, and the real title is an <h2> inside a later link.
            var heading = card.querySelector('h2');
            var titled = card.querySelector('.title2 a[href]');
            var link = titled || (heading && (heading.querySelector('a[href]') || (heading.closest && heading.closest('a[href]')))) || card.querySelector('a[href]');
            var url = link && absolute(link.getAttribute('href'), HOME);
            // Never fall back to a link's own text first: on the mobile template that is the "Озв+Суб" badge.
            var poster = card.querySelector('img[alt]');
            var linkTitle = link && (link.getAttribute('title') || '').replace(/^Перегляд:\s*/i, '');
            var title = (titled ? text(titled) : '') || text(heading) || (poster && poster.getAttribute('alt')) || linkTitle || text(link);
            title = String(title || '').replace(/\s+/g, ' ').trim();
            if (!url || new URL(url).hostname !== 'anitube.in.ua' || !title || seen[url]) return null;
            seen[url] = true;
            // The year tells an old adaptation from a new one of the same name; the card's text carries it ("Рік виходу аніме: 2025").
            var info = String(card.textContent || '').replace(/\s+/g, ' ');
            var year = (info.match(/Рік виходу аніме:\s*(\d{4})/) || [])[1] || '';
            var count = (info.match(/Серій:\s*(\d+(?:\s*з\s*\d+)?)/) || [])[1] || '';
            var note = [year, count ? count + ' сер.' : '', text(card.querySelector('.short-meta')), text(card.querySelector('.up-series'))].map(function (part) { return part.replace(/\s+/g, ' ').trim(); }).filter(Boolean).join(' · ');
            return { title: title, url: url, note: note, year: year };
        }).filter(Boolean);
    }
    function sources(html, base) {
        var doc = page(html), rows = list(doc, '.playlists-lists > .playlists-items');
        if (rows.length < 2) return [];
        var episodes = list(doc, '.playlists-videos li[data-file][data-id]');
        var result = [];
        // Some shows have no row of voice teams: only "озвучення / субтитри" and then the players (ids "0_0" and "0_0_0").
        if (rows.length === 2) {
            list(rows[0], 'li[data-id]').forEach(function (mode) {
                var mid = mode.getAttribute('data-id');
                list(rows[1], 'li[data-id]').filter(function (p) { return p.getAttribute('data-id').indexOf(mid + '_') === 0; }).forEach(function (player) {
                    var pid = player.getAttribute('data-id');
                    var eps = episodes.filter(function (e) { return e.getAttribute('data-id') === pid; }).map(function (e) {
                        return { title: text(e), url: absolute(e.getAttribute('data-file'), base) };
                    }).filter(function (e) { return e.title && e.url; });
                    if (eps.length) result.push({ mode: text(mode), variant: '', player: text(player), episodes: eps });
                });
            });
            return result;
        }
        var modes = list(rows[0], 'li[data-id]'), variants = list(rows[1], 'li[data-id]');
        var players = list(rows[2], 'li[data-id]');
        modes.forEach(function (mode) {
            var mid = mode.getAttribute('data-id');
            variants.filter(function (v) { return v.getAttribute('data-id').indexOf(mid + '_') === 0; }).forEach(function (variant) {
                var vid = variant.getAttribute('data-id');
                players.filter(function (p) { return p.getAttribute('data-id').indexOf(vid + '_') === 0; }).forEach(function (player) {
                    var pid = player.getAttribute('data-id');
                    var eps = episodes.filter(function (e) { return e.getAttribute('data-id') === pid; }).map(function (e) {
                        return { title: text(e), url: absolute(e.getAttribute('data-file'), base) };
                    }).filter(function (e) { return e.title && e.url; });
                    if (eps.length) result.push({ mode: text(mode), variant: text(variant), player: text(player), episodes: eps });
                });
            });
        });
        return result;
    }
    function media(url) { return /^https:\/\//i.test(url) && /\.(m3u8|mp4|mpd|webm)(?:[?#]|$)/i.test(url); }

    function episodeDate(value) {
        var m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
        if (!m) return '';
        var y = +m[1], month = +m[2], day = +m[3];
        var days = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        return y >= 1900 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1] ? m[3] + '.' + m[2] + '.' + m[1] : '';
    }
    function hlsInfo(value, base) {
        var best = {height: 0, bandwidth: 0}, qualities = {}, rates = {}, pending = null;
        var lines = String(value || '').slice(0, 1000000).split(/\r?\n/);
        if (!/^#EXTM3U/.test(lines[0] || '')) return best;
        // A variant URL alone would lose external audio/subtitle groups. Keep such masters intact.
        var externalTracks = lines.some(function (line) { return /^#EXT-X-MEDIA:/.test(line) && /(?:[:,])\s*URI=/.test(line); });
        lines.forEach(function (line) {
            line = line.trim();
            if (!line) return;
            if (!/^#EXT-X-STREAM-INF:/.test(line)) {
                if (line.charAt(0) !== '#' && pending) {
                    var url = absolute(line, base), label = pending.height + 'p';
                    if (base && !externalTracks && pending.height && media(url) && /\.m3u8(?:[?#]|$)/i.test(url) &&
                        !new URL(url).username && !new URL(url).password && (!qualities[label] || pending.bandwidth > rates[label])) {
                        qualities[label] = url; rates[label] = pending.bandwidth;
                    }
                    pending = null;
                }
                return;
            }
            var size = line.match(/(?:[:,])\s*RESOLUTION=(\d+)x(\d+)/i);
            var rate = line.match(/(?:[:,])\s*BANDWIDTH=(\d+)/i);
            var height = size ? +size[2] : 0;
            pending = {height: height, bandwidth: rate ? +rate[1] : 0};
            if (height > best.height || (height === best.height && pending.bandwidth > best.bandwidth)) best = pending;
        });
        best.qualities = qualities;
        return best;
    }
    function playbackFile(stream, info, adaptive) {
        var qualities = info && info.qualities;
        var names = Object.keys(qualities || {}).sort(function (a, b) { return parseInt(b, 10) - parseInt(a, 10); });
        if (!names.length) return {url: stream};
        var choices = {};
        if (adaptive) choices.AUTO = {call: function (item, done) { done(stream); }};
        names.forEach(function (name, index) {
            var url = qualities[name];
            // Lampa's documented quality callbacks keep manual selection, while a saved global 480p
            // preference cannot replace this episode's maximum start. No global setting is changed.
            choices[name] = {call: function (item, done) { done(url); }};
            if (!index) choices[name].url = url;
        });
        return {url: qualities[names[0]], quality: choices};
    }
    // Lampa otherwise runs a second HLS parser even when a native stream is already prepared.
    // The public change_quality argument skips that parser, without changing the video engine.
    var nativePlayback = null;
    function useNativePlayback(owner) {
        var player = Lampa.PlayerVideo;
        if (!player || typeof player.url !== 'function') return;
        if (nativePlayback) { nativePlayback.owner = owner; return; }
        var state = {player: player, original: player.url, owner: owner};
        state.wrapper = function (url, changed) {
            var work = Lampa.Player.playdata && Lampa.Player.playdata();
            var prepared = state.owner && work && work.anitube_owner === state.owner && work.anitube_native_prepared && work.url === url;
            return state.original.call(this, url, prepared ? true : changed);
        };
        nativePlayback = state; player.url = state.wrapper;
    }
    function restoreNativePlayback(owner) {
        var state = nativePlayback;
        if (!state || state.owner !== owner) return;
        state.owner = '';
        if (state.player.url === state.wrapper) state.player.url = state.original;
        nativePlayback = null;
    }
    function streamInfo(url, done, scope) {
        if (!media(url) || !/\.m3u8(?:[?#]|$)/i.test(url)) return done({height: 0, bandwidth: 0});
        var finished = false;
        var timer = setTimeout(function () { finish({height: 0, bandwidth: 0}); }, 8000);
        function finish(info) { if (finished) return; finished = true; clearTimeout(timer); done(info); }
        function read(value) { finish(hlsInfo(value, url)); }
        if (window.Lampa && Lampa.Platform && Lampa.Platform.is('android')) {
            direct(url, {dataType: 'text'}, read, function () { finish({height: 0, bandwidth: 0}); }, scope);
        } else {
            var req = $.ajax({url: url, dataType: 'text', timeout: 7000, success: read, error: function () { finish({height: 0, bandwidth: 0}); }});
            if (scope && scope.requests && req) scope.requests.push(req);
        }
    }

    // Moon configuration is read as data. Never evaluate downloaded JavaScript.
    function moonPage(value) {
        try {
            var u = new URL(value);
            return u.protocol === 'https:' && /^(?:www\.)?moonanime\.(net|art)$/.test(u.hostname) && !u.port && !u.search && !u.hash && !u.username && !u.password && /^\/(?:iframe|vod)\/[a-zA-Z0-9_-]{5,100}\/?$/.test(u.pathname);
        } catch (e) { return false; }
    }
    function jsString(literal) {
        var quote = literal.charAt(0), out = '';
        if ((quote !== '"' && quote !== "'") || literal.charAt(literal.length - 1) !== quote) return '';
        for (var i = 1; i < literal.length - 1; i++) {
            var c = literal.charAt(i);
            if (c !== '\\') { out += c; continue; }
            c = literal.charAt(++i);
            if (c === 'u' || c === 'x') {
                var n = c === 'u' ? 4 : 2, digits = literal.substr(i + 1, n);
                if (!new RegExp('^[a-fA-F0-9]{' + n + '}$').test(digits)) return '';
                out += String.fromCharCode(parseInt(digits, 16)); i += n;
            } else out += ({n: '\n', r: '\r', t: '\t', b: '\b', f: '\f'})[c] || c;
        }
        return out;
    }
    function utf8(binary) {
        try { return decodeURIComponent(binary.split('').map(function (c) { return '%' + ('0' + c.charCodeAt(0).toString(16)).slice(-2); }).join('')); }
        catch (e) { return binary; }
    }
    function moonMedia(value) {
        try {
            var u = new URL(value);
            return media(value) && !u.username && !u.password && !u.port && /^[a-z0-9.-]+$/i.test(u.hostname) && !/^(?:localhost|\d+\.\d+\.\d+\.\d+)$/.test(u.hostname);
        } catch (e) { return false; }
    }
    // A player may expose one master URL or an explicit [1080p]URL,[720p]URL list.
    function moonSources(value) {
        var input = String(value || '').trim(), result = [];
        if (moonMedia(input)) return [{url: input, quality: 0}];
        input.split(/,(?=\s*\[[^\]]+\])/).forEach(function (part) {
            var m = part.trim().match(/^\[(\d{3,4})p?\]\s*(https:\/\/\S+)$/i);
            if (m && +m[1] <= 4320 && moonMedia(m[2])) result.push({url: m[2], quality: +m[1]});
        });
        return result.sort(function (a, b) { return b.quality - a.quality; });
    }
    function moonConfig(html) {
        var raw = String(html || '');
        if (raw.length > 3000000) return null;
        var code = raw, encoded;
        var wrappers = /atob\(\s*["']([A-Za-z0-9+/=]+)["']\s*\)/g;
        // Both public-page wrapper generations are data transforms, never script execution.
        function unwrap(bytes, modern) {
            var offset = modern ? 33 : 32, output = '', previous = bytes.charCodeAt(0);
            if (bytes.length <= offset) return '';
            for (var i = offset; i < bytes.length; i++) {
                var b = bytes.charCodeAt(i), k = bytes.charCodeAt((modern ? 1 : 0) + (i - offset) % 32);
                output += String.fromCharCode(b ^ k ^ (modern ? previous : 0));
                previous = (b + k) & 255;
            }
            return utf8(output);
        }
        while ((encoded = wrappers.exec(raw))) {
            if (encoded[1].length > 1500000) continue;
            try {
                var bytes = atob(encoded[1]);
                var modern = unwrap(bytes, true), legacy = unwrap(bytes, false);
                var recognised = function (value) { return /Playerjs\s*\(|\brawVideo\s*=|\bfile\s*:/.test(value); };
                if (recognised(modern)) { code = modern; break; }
                if (recognised(legacy)) { code = legacy; break; }
            } catch (e) { /* not a recognised wrapper */ }
        }
        function decodeValue(value) {
            if (/^["']/.test(value)) return jsString(value);
            var call = value.match(/^([A-Za-z_$][\w$]*)\(\s*(["'])([A-Za-z0-9+/=]+)\2\s*\)$/);
            if (!call) return '';
            var escaped = call[1].replace(/[$]/g, '\\$');
            var body = code.match(new RegExp('function\\s+' + escaped + '\\s*\\(\\s*[A-Za-z_$][\\w$]*\\s*\\)\\s*\\{([^}]{1,4000})\\}'));
            var key = body && body[1].match(/(?:var|let|const)\s+\w+\s*=\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/);
            if (!key) return ''; // no borrowed/static fallback keys; only bytes carried by this page
            key = jsString(key[1]);
            if (!key || key.length > 1000) return '';
            try {
                key = unescape(encodeURIComponent(key));
                var encrypted = atob(call[3]), result = '';
                for (var j = 0; j < encrypted.length; j++) result += String.fromCharCode(encrypted.charCodeAt(j) ^ key.charCodeAt(j % key.length));
                return utf8(result);
            } catch (e) { return ''; }
        }
        // Read literal/call values in either old Playerjs fields or modern rawVideo/rawSubtitle variables.
        function field(name, variable) {
            var valuePattern = '("(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|[A-Za-z_$][\\w$]*\\(\\s*(?:"[A-Za-z0-9+/=]+"|\'[A-Za-z0-9+/=]+\')\\s*\\))';
            var patterns = [new RegExp('\\b(?:var|let|const)\\s+' + variable + '\\s*=\\s*' + valuePattern),
                new RegExp('[,{]\\s*["\']?' + name + '["\']?\\s*:\\s*' + valuePattern)];
            for (var i = 0; i < patterns.length; i++) {
                var m = code.match(patterns[i]);
                if (m) { var value = decodeValue(m[1]); if (value) return value; }
            }
            return '';
        }
        var sources = moonSources(field('file', 'rawVideo'));
        if (!sources.length) return null;
        var host = new URL(sources[0].url).hostname, subtitles = [], seen = {};
        var caption = field('subtitle', 'rawSubtitle');
        [host, 'moonanime.net', 'moonanime.art'].forEach(function (domain) {
            subtitleList(caption, domain).forEach(function (item) { if (!seen[item.url]) { seen[item.url] = true; subtitles.push(item); } });
        });
        return {url: sources[0].url, quality: sources[0].quality, sources: sources, subtitles: subtitles};
    }
    function browserChallenge(value) {
        var text = String(value || '').slice(0, 200000);
        return /<title>\s*Just a moment|Enable JavaScript and cookies to continue|cf-chl-widget/i.test(text);
    }
    // Observe the actual TV player, rather than treating an HLS address as proof of playback.
    function watchMoonPlayback(work, report, onReady) {
        var listener = Lampa.PlayerVideo && Lampa.PlayerVideo.listener;
        if (!listener || !listener.follow || !listener.remove) return function () {};
        var ended = false;
        var prefix = work.anitube_moon === false ? 'AT-P' : 'AT-M';
        var timer = setTimeout(function () { fail(prefix + '4', 'Плеєр не почав відтворення за 25 секунд. Спробуй інший плеєр.'); }, 25000);
        function stop() {
            if (ended) return;
            ended = true; clearTimeout(timer);
            listener.remove('canplay', ready); listener.remove('timeupdate', progress); listener.remove('error', error);
            if (Lampa.Player.listener && Lampa.Player.listener.remove) Lampa.Player.listener.remove('destroy', stop);
        }
        function ready() { if (!ended) { stop(); report('', ''); if (onReady) onReady(); } }
        function progress(event) { if (event && Number(event.currentTime || event.time) > 0) ready(); }
        function fail(code, message) {
            if (ended) return;
            stop();
            var current = Lampa.Player.playdata && Lampa.Player.playdata();
            if (current && current.anitube_owner === work.anitube_owner && current.url === work.url && Lampa.Player.close) Lampa.Player.close();
            report(code, message);
        }
        function error(event) {
            if (!event || !event.fatal) return;
            var detail = String(event.error || event.details || '');
            var reason = /manifest/i.test(detail) ? 'Не завантажився список відеопотоку.' : 'Хостинг не віддав відео або його фрагмент.';
            fail(prefix + '3', reason + ' Спробуй інший плеєр.');
        }
        listener.follow('canplay', ready); listener.follow('timeupdate', progress); listener.follow('error', error);
        if (Lampa.Player.listener && Lampa.Player.listener.follow) Lampa.Player.listener.follow('destroy', stop);
        return stop;
    }

    function moonStreamFresh(entry) {
        if (!entry.streamAt || Date.now() - entry.streamAt > 120000) return false;
        try {
            var expires = Number(new URL(entry.stream).searchParams.get('expires'));
            return !expires || expires * 1000 > Date.now() + 30000;
        } catch (e) { return false; }
    }
    // Moon's segments need Accept and Accept-Language, which the browser sends and a TV's native player cannot be given.
    // Moon alone uses Lampa's own player with hls.js; the owner's settings return when that player closes.
    var MOON_PLAYER_SAVED = 'anitube_moon_player_saved';
    function restoreMoonPlayer() {
        var saved = String(Lampa.Storage.get(MOON_PLAYER_SAVED, '') || '').split('|');
        if (saved.length < 2) return;
        Lampa.Storage.set('player', saved[0], true);
        Lampa.Storage.set('player_hls_method', saved[1], true);
        if (saved[2]) Lampa.Storage.set('video_quality_default', saved[2], true);
        Lampa.Storage.set(MOON_PLAYER_SAVED, '', true);
    }
    function tvPlatform() { return !!(Lampa.Platform && (Lampa.Platform.is('tizen') || Lampa.Platform.is('webos'))); }
    function useMoonPlayer() {
        var listener = Lampa.Player.listener;
        if (!tvPlatform() || !listener || !listener.follow || !listener.remove) return;
        if (!Lampa.Storage.get(MOON_PLAYER_SAVED, '')) {
            Lampa.Storage.set(MOON_PLAYER_SAVED, [Lampa.Storage.field('player'), Lampa.Storage.field('player_hls_method'), Lampa.Storage.field('video_quality_default')].join('|'), true);
            listener.follow('destroy', function restore() {
                listener.remove('destroy', restore);
                restoreMoonPlayer();
            });
        }
        Lampa.Storage.set('player', 'inner', true);
        Lampa.Storage.set('player_hls_method', 'hlsjs', true);
        Lampa.Storage.set('video_quality_default', '1080', true);
    }
    function autoQualityEnabled() {
        return false;
    }
    // Moon starts at its highest quality. With the setting on, repeated or long stalls lower it one step.
    function watchMoonQuality() {
        var player = Lampa.PlayerVideo, listener = player && player.listener;
        if (!listener || !listener.follow || !listener.remove || !player.video) return function () {};
        var levels = [], video = null, timer = null, stalls = [], calm = 0, initialized = false, stopped = false;
        function showLevel(level) {
            var panel = Lampa.PlayerPanel;
            if (level && panel && panel.render) panel.render().find('.player-panel__quality').text(level.title || level.height + 'p');
        }
        function ordered() {
            return levels.slice().sort(function (a, b) { return (Number(b.height) || 0) - (Number(a.height) || 0); });
        }
        function clearStall() { clearTimeout(timer); timer = null; }
        function lower() {
            clearStall();
            stalls = [];
            calm = Date.now() + 30000;
            var list = ordered(), next = list[Math.max(0, list.findIndex(function (level) { return level.selected; })) + 1];
            if (!next) return;
            next.enabled = true;
            showLevel(next);
            Lampa.Noty.show('Погане з\'єднання, знижую якість' + (next.title ? ' до ' + next.title : ''), {time: 6000});
        }
        function waiting() {
            var now = Date.now();
            if (timer || now < calm || !video || video.seeking || !(video.currentTime > 3) || !autoQualityEnabled()) return;
            stalls = stalls.filter(function (time) { return now - time < 60000; });
            stalls.push(now);
            if (stalls.length >= 3) lower();
            else timer = setTimeout(lower, 6000);
        }
        function release() {
            if (!video) return;
            video.removeEventListener('waiting', waiting);
            video.removeEventListener('playing', clearStall);
            video = null;
        }
        function onLevels(event) {
            levels = (event && event.levels) || [];
            levels.forEach(function (level) { level.quality = level.title || level.height + 'p'; });
            var next = player.video();
            if (next !== video && next && next.addEventListener) {
                release();
                video = next;
                video.addEventListener('waiting', waiting);
                video.addEventListener('playing', clearStall);
            }
            var top = ordered()[0];
            if (top && !initialized) { top.enabled = true; initialized = true; }
            if (Lampa.PlayerPanel && Lampa.PlayerPanel.quality) Lampa.PlayerPanel.quality(levels, '');
            var selected = levels.filter(function (level) { return level.selected; })[0];
            showLevel(selected);
        }
        function stop() {
            if (stopped) return;
            stopped = true;
            clearStall();
            release();
            listener.remove('levels', onLevels);
            if (Lampa.Player.listener && Lampa.Player.listener.remove) Lampa.Player.listener.remove('destroy', stop);
        }
        listener.follow('levels', onLevels);
        if (Lampa.Player.listener && Lampa.Player.listener.follow) Lampa.Player.listener.follow('destroy', stop);
        return stop;
    }

    function moonFailure(xhr, viaProxy) {
        var status = xhr && xhr.status, upstream = 0;
        if (viaProxy && status === 424) {
            try {
                var data = JSON.parse(xhr.responseText || '{}');
                if (data.code === 'moon_relay_missing') return 'Moon: потрібно оновити хмарний помічник плеєра.';
                var message = data.error || '';
                upstream = Number((String(message).match(/HTTP (\d{3})/) || [])[1]) || 0;
            } catch (e) { /* keep the relay status */ }
        }
        if (viaProxy && status === 404) return 'Moon: у проксі немає маршруту /moon. Потрібне оновлення Worker.';
        if (viaProxy && status === 403) return 'Moon: проксі відмовив у доступі (HTTP 403). Перевір адресу та ключ проксі.';
        var code = upstream || status;
        return code ? 'Moon: не вдалося отримати сторінку плеєра (HTTP ' + code + '). Спробуй Ashdi або іншу серію.'
            : 'Moon: немає з’єднання з плеєром. Спробуй Ashdi або іншу серію.';
    }
    function moonStream(url, success, failure) {
        if (!moonPage(url)) return failure('некоректна адреса Moon');
        function read(html) {
            var config = moonConfig(html);
            if (!config) return failure(browserChallenge(html) ? 'Moon: хостинг вимагає перевірку браузера. Відеоплеєр телевізора її не проходить.' : 'Moon: сторінка не містить підтримуваної конфігурації відео. Спробуй Ashdi або іншу серію.');
            success(config.url, config.subtitles, config.quality);
        }
        function proxy() {
            ajaxRetry({url: homeUrl(homeProxy(), 'moon', 'url', url), dataType: 'text', timeout: 20000, success: read,
                error: function (xhr) { failure(moonFailure(xhr, true)); }});
        }
        if (window.Lampa && Lampa.Platform && Lampa.Platform.is('android')) {
            direct(url, {dataType: 'text', headers: {'Accept': '*/*'}}, read, function () { proxy(); });
        } else {
            $.ajax({url: url, dataType: 'text', timeout: 8000, success: read, error: proxy});
        }
    }

    // ---- Network: Lampa's native request on Android first, Netlify proxy as fallback -------------------------------
    // Address of the optional home-network helper (home-proxy/server.mjs) for TVs that cannot reach AniTube themselves.
    // The public Cloudflare Worker is built in; it does not need a client key. A key is only used for a custom proxy or the home box.
    var DEFAULT_PROXY = 'https://anitube-proxy.dezmand39.workers.dev';
    function customProxy() {
        var value = '';
        try { value = String((window.Lampa && Lampa.Storage && Lampa.Storage.field('anitube_proxy')) || '').trim().replace(/\/+$/, ''); } catch (e) {}
        return /^https?:\/\/\S+$/i.test(value) ? value : '';
    }
    function homeProxy() { return customProxy() || DEFAULT_PROXY; }
    // The built-in Worker is public. A saved custom-proxy key is never attached to its requests.
    function storedProxyKey() {
        var typed = '';
        try { typed = String((window.Lampa && Lampa.Storage && Lampa.Storage.field('anitube_proxy_key')) || '').trim(); } catch (e) {}
        return typed;
    }
    function homeKey() { return customProxy() ? storedProxyKey() : ''; }
    function clearRemovedSettings() {
        try {
            if (!window.Lampa || !Lampa.Storage) return;
            Lampa.Storage.set('anitube_proxy', '', true);
            Lampa.Storage.set('anitube_proxy_key', '', true);
            Lampa.Storage.set('anitube_box', '', true);
            Lampa.Storage.set('anitube_auto_quality', false, true);
            Lampa.Storage.set('anitube_follow_mode', 'any', true);
        } catch (e) {}
    }
    function homeUrl(home, action, name, value) {
        var key = homeKey();
        return home + '/' + action + '?' + name + '=' + encodeURIComponent(value) + (key ? '&key=' + encodeURIComponent(key) : '');
    }
    // The route from a home connection to Cloudflare (Worker, AniTube, Moon) sometimes loses 10-30% of packets: a request then never gets
    // an HTTP answer (status 0). Such a request is repeated once; an answer of any HTTP status, and a request cancelled on purpose, is not.
    function trackRequest(scope, request) {
        if (scope && request && typeof request.abort === 'function') {
            if (scope.closed) request.abort(); else scope.requests.push(request);
        }
        return request;
    }
    function cancelRequests(scope) {
        if (!scope) return;
        scope.closed = true;
        scope.requests.splice(0).forEach(function (request) { request.abort(); });
    }
    function ajaxScoped(settings, scope) {
        if (scope && scope.closed) return;
        if (scope) {
            ['success', 'error'].forEach(function (name) {
                var listener = settings[name];
                if (listener) settings[name] = function () { if (!scope.closed) listener.apply(this, arguments); };
            });
        }
        return trackRequest(scope, $.ajax(settings));
    }
    function ajaxRetry(settings, scope) {
        if (scope && scope.closed) return;
        var failed = settings.error, succeeded = settings.success, repeated = false, stopped = false, retry, request;
        if (succeeded) settings.success = function () {
            if (!stopped && (!scope || !scope.closed)) succeeded.apply(this, arguments);
        };
        settings.error = function (xhr, status) {
            if (stopped || (scope && scope.closed)) return;
            if (!repeated && xhr && !xhr.status && status !== 'abort') {
                repeated = true;
                retry = setTimeout(function () { request = $.ajax(settings); }, 500);
                return;
            }
            if (failed) failed.apply(this, arguments);
        };
        request = $.ajax(settings);
        return trackRequest(scope, {abort: function () {
            stopped = true;
            clearTimeout(retry);
            if (request && request.abort) request.abort();
        }});
    }
    function proxyText(action, value, success, failure, scope) {
        // Neither the helper nor the Netlify function caches anything; AniTube is fetched on demand.
        var home = homeProxy();
        var name = action === 'search' ? 'q' : 'url';
        var url = home ? homeUrl(home, action, name, value) : API + '?action=' + action + '&' + name + '=' + encodeURIComponent(value);
        ajaxRetry({url: url, dataType: 'text', timeout: 20000, cache: false, success: success, error: failure}, scope);
    }
    function proxyPlaylist(url, success, failure, scope) {
        var home = homeProxy();
        ajaxRetry({url: home ? homeUrl(home, 'playlist', 'url', url) : API + '?action=playlist&url=' + encodeURIComponent(url), dataType: 'json', timeout: 25000, cache: false, success: success, error: failure}, scope);
    }
    function proxyEmbed(url, success, failure, scope) {
        var home = homeProxy();
        if (!home) return failure('домашній проксі не налаштовано');
        ajaxRetry({url: homeUrl(home, 'embed', 'url', url), dataType: 'text', timeout: 20000, cache: false, success: success, error: failure}, scope);
    }
    function reason(e) {
        if (e && e.status) return 'HTTP ' + e.status;
        var raw = e && (e.responseText || e.message || e);
        if (raw && typeof raw === 'object') raw = JSON.stringify(raw);
        return String(raw || 'без відповіді').slice(0, 140);
    }
    // ---- Home box: an Android TV box in the same network (home-proxy/box-relay.mjs under Termux) ---------------------------
    // The sites that show their players only to visitors from Ukraine (uafix) refuse the Cloudflare Worker, and a Smart TV
    // cannot read them itself. The box asks them from the home connection, which is an ordinary Ukrainian visitor.
    var BOX_PORT = 8787;
    var boxNote = '';
    function boxAddress() {
        return '';
    }
    function boxRequest(path, params, dataType, success, failure) {
        var base = boxAddress();
        if (!base) return failure(null);
        var key = storedProxyKey();
        var query = Object.keys(params).filter(function (name) { return params[name] !== '' && params[name] != null; })
            .map(function (name) { return name + '=' + encodeURIComponent(params[name]); });
        if (key) query.push('key=' + encodeURIComponent(key));
        query = query.join('&');
        $.ajax({url: base + '/' + path + '?' + query, dataType: dataType, timeout: 25000, cache: false, success: success, error: failure});
    }
    // Text that a server sent as UTF-8 but that was read as Windows-1252/Latin-1 ("Ð½Ðµ" instead of "не"). This happens when a helper's own source
    // was pasted or saved with the wrong encoding. The bytes are put back and read as UTF-8; anything that is not such text is returned as it is.
    var CP1252_BYTES = {8364: 128, 8218: 130, 402: 131, 8222: 132, 8230: 133, 8224: 134, 8225: 135, 710: 136, 8240: 137, 352: 138, 8249: 139, 338: 140, 381: 142,
        8216: 145, 8217: 146, 8220: 147, 8221: 148, 8226: 149, 8211: 150, 8212: 151, 732: 152, 8482: 153, 353: 154, 8250: 155, 339: 156, 382: 158, 376: 159};
    function repairText(value) {
        if (typeof value !== 'string' || !/[\u00c2-\u00f4][\u0080-\u00bf\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013-\u203a\u20ac\u2122]/.test(value)) return value;
        var hex = '';
        for (var i = 0; i < value.length; i++) {
            var code = value.charCodeAt(i), byte = code < 256 ? code : CP1252_BYTES[code];
            if (byte === undefined) return value;
            hex += '%' + (byte < 16 ? '0' : '') + byte.toString(16);
        }
        try { return decodeURIComponent(hex); } catch (e) { return value; }
    }
    // Why the box did not help, in words: its own explanation when it answered, otherwise a hint about the likely cause.
    function boxReason(xhr) {
        var base = boxAddress(), host = base.replace(/^https?:\/\//i, '');
        try {
            var said = xhr && xhr.responseText && repairText(JSON.parse(xhr.responseText).error);
            if (said) return 'приставка ' + host + ': ' + String(said).slice(0, 120);
        } catch (e) {}
        if (xhr && xhr.status) return 'приставка ' + host + ': HTTP ' + xhr.status;
        if (window.location && window.location.protocol === 'https:' && /^http:/i.test(base)) return 'приставка ' + host + ' недоступна: Lampa відкрита через https, тож браузер блокує http-адресу';
        return 'приставка ' + host + ' не відповідає: перевір, що вона ввімкнена, в тій самій Wi-Fi і ретранслятор запущено';
    }
    function boxCheck() {
        if (!boxAddress()) return Lampa.Noty.show('ДубльUA: адресу приставки не вказано (Налаштування → ДубльUA → Адреса приставки)', {time: 6000});
        boxRequest('check', {}, 'json', function (data) {
            var parts = ((data && data.results) || []).map(function (r) { return r.name + ': ' + (r.ok ? 'ок' : 'не працює (' + r.error + ')'); });
            Lampa.Noty.show('Приставка ' + boxAddress().replace(/^https?:\/\//i, '') + ' відповіла. ' + (parts.join('; ') || 'без деталей'), {time: 10000});
        }, function (xhr) { Lampa.Noty.show('ДубльUA: ' + boxReason(xhr), {time: 8000}); });
    }
    // ---- The member's own uafix.net account, kept the way the UAKino plugin keeps it -----------------------------------------------------
    // uafix shows a visitor from outside Ukraine only a trailer, but shows the player to a signed-in member. The login and password are typed
    // in Lampa's settings (Налаштування → AniTube → UAflix — акаунт); the owner's helper signs in (POST /uf/login) and returns the session cookie,
    // which is kept in Lampa and sent back with the uafix requests. Without a login nothing here does anything.
    var UAFIX_FAIL_PAUSE = 6 * 3600 * 1000;
    function stored(name) { try { return String(Lampa.Storage.get(name, '') || ''); } catch (e) { return ''; } }
    function uafixCookie() { return stored('anitube_uafix_cookie'); }
    function uafixCredentials() { return !!(stored('anitube_uafix_login') && stored('anitube_uafix_pass')); }
    function uafixClearCookie() { try { Lampa.Storage.set('anitube_uafix_cookie', ''); } catch (e) {} }
    function uafixLogin(done) {
        var login = stored('anitube_uafix_login'), password = stored('anitube_uafix_pass');
        if (!login || !password) return done(false, 'вкажіть логін і пароль');
        $.ajax({url: homeProxy() + '/uf/login' + (homeKey() ? '?key=' + encodeURIComponent(homeKey()) : ''), type: 'POST', contentType: 'application/json',
            data: JSON.stringify({login: login, password: password}), dataType: 'json', timeout: 30000, cache: false,
            success: function (data) {
                if (data && data.ok && data.cookie) {
                    try { Lampa.Storage.set('anitube_uafix_cookie', String(data.cookie)); Lampa.Storage.set('anitube_uafix_fail', 0); } catch (e) {}
                    return done(true);
                }
                uafixClearCookie();
                done(false, (data && data.error) || 'помилка входу');
            },
            error: function (xhr) {
                var said = '';
                try { said = repairText(JSON.parse(xhr.responseText).error) || ''; } catch (e) {}
                uafixClearCookie();
                // Only a refusal by uafix itself pauses the automatic attempts; a network failure does not.
                if (xhr && (xhr.status === 401 || xhr.status === 429)) { try { Lampa.Storage.set('anitube_uafix_fail', Date.now()); } catch (e) {} }
                done(false, xhr && xhr.status === 404 ? 'Worker або бот ще без входу в UAflix: оновіть їх (див. BETA.md)' : said || 'проксі не відповів' + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : ''));
            }});
    }
    // Before a uafix request: sign in when a login is saved but there is no cookie yet (not again within six hours after uafix refused it).
    function uafixEnsureLogin(done) {
        var failedAt = Number(stored('anitube_uafix_fail')) || 0;
        if (uafixCookie() || !uafixCredentials() || Date.now() - failedAt < UAFIX_FAIL_PAUSE) return done();
        uafixLogin(function () { done(); });
    }
    function uafixStatus() {
        var login = stored('anitube_uafix_login');
        return uafixCookie() ? 'Вхід виконано' + (login ? ' (' + login + ')' : '') : 'Вхід не виконано';
    }
    function uafixRefreshUI() {
        try {
            var logged = !!uafixCookie();
            var enter = $('.settings-param[data-name="anitube_uafix_enter"]');
            enter.find('.settings-param__name').text(logged ? 'Вийти' : 'Увійти');
            enter.find('.settings-param__descr').text(uafixStatus());
            $('.settings-param[data-name="anitube_uafix_pass"]').toggleClass('hide', logged);
        } catch (e) {}
    }
    function uafixLoginWithNotice() {
        Lampa.Noty.show('UAflix: вхід…');
        uafixLogin(function (ok, why) { Lampa.Noty.show('UAflix: ' + (ok ? 'вхід виконано' : why), {time: ok ? 3000 : 8000}); uafixRefreshUI(); });
    }
    function uafixLogout() {
        uafixClearCookie();
        try { Lampa.Storage.set('anitube_uafix_pass', ''); Lampa.Storage.set('anitube_uafix_fail', 0); } catch (e) {}
        try { $('.settings-param[data-name="anitube_uafix_pass"] .settings-param__value').text(''); } catch (e) {}
        Lampa.Noty.show('UAflix: вихід виконано');
        uafixRefreshUI();
    }
    // Added to an error about a source that needs a Ukrainian address when the device can neither ask it itself nor use a box.
    function boxHint() {
        var android = !!(window.Lampa && Lampa.Platform && Lampa.Platform.is('android'));
        return boxAddress() || android ? '' : ' Без приставки UAflix можна дивитися через джерело UAFilms (чип «Джерело») або з власним безкоштовним акаунтом uafix.net: Налаштування → ДубльUA → «UAflix — акаунт».';
    }
    // Lampa on Android can send native requests that are not limited by browser CORS rules.
    function direct(url, options, success, failure, scope) {
        if (scope && scope.closed) return;
        if (!(window.Lampa && Lampa.Platform && Lampa.Platform.is('android') && Lampa.Reguest)) return failure('не Android');
        var headers = {'Accept-Language': 'uk-UA,uk;q=0.9,en;q=0.8', 'Referer': HOME};
        Object.keys(options.headers || {}).forEach(function (key) { headers[key] = options.headers[key]; });
        var params = {headers: headers, timeout: 20000};
        if (options.dataType) params.dataType = options.dataType;
        try {
            var request = new Lampa.Reguest()['native'](url, function () {
                if (!scope || !scope.closed) success.apply(this, arguments);
            }, function () {
                if (!scope || !scope.closed) failure.apply(this, arguments);
            }, options.post, params);
            return trackRequest(scope, request);
        } catch (e) { failure(e); }
    }
    function attribute(tag, name) {
        var match = tag.match(new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(["\'])(.*?)\\1', 'i'));
        return match ? match[2] : '';
    }
    function directPlaylist(url, success, failure, scope) {
        var article;
        try { article = new URL(url); } catch (e) { return failure('некоректна адреса'); }
        if (article.protocol !== 'https:' || article.hostname !== 'anitube.in.ua' || article.port || !/^\/\d+-[^/]+\.html$/.test(article.pathname)) return failure('некоректна адреса');
        direct(article.href, {dataType: 'text'}, function (html) {
            html = String(html);
            var container = html.match(/<[^<>]*\b(?:id|class)=["'][^"']*\bplaylists-ajax\b[^"']*["'][^<>]*>/i);
            var hash = html.match(/\bdle_login_hash\s*=\s*['"]([a-f\d]{16,128})['"]/i);
            if (!container || !hash) return failure('на сторінці немає плейлиста');
            var newsId = attribute(container[0], 'data-news_id'), xfield = attribute(container[0], 'data-xfname');
            if (!/^\d{1,10}$/.test(newsId) || !/^[a-z\d_]{1,80}$/i.test(xfield)) return failure('некоректні дані плейлиста');
            var body = 'news_id=' + newsId + '&xfield=' + xfield + '&user_hash=' + hash[1];
            direct(HOME + 'engine/ajax/playlists.php', {post: body, headers: {
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                'X-Requested-With': 'XMLHttpRequest',
                'Referer': article.href
            }}, function (data) {
                if (typeof data === 'string') {
                    try { data = JSON.parse(data); } catch (e) { return failure('некоректний JSON'); }
                }
                if (data && data.success === true && typeof data.response === 'string') success(data);
                else failure('плейлист недоступний');
            }, failure, scope);
        }, failure, scope);
    }
    // Ashdi embed pages state their HLS URL in plain text; no provider script is run.
    function ashdiPage(value) {
        try {
            var page = new URL(value);
            return page.protocol === 'https:' && page.hostname === 'ashdi.vip' && !page.port && /^\/vod\/\d+$/.test(page.pathname);
        } catch (e) { return false; }
    }
    // Player pages list soft subtitles as subtitle:"[Українські]https://ashdi.vip/player/subtitle/297051_ua.vtt" (several separated by commas).
    // Only .vtt/.srt files on the player's own host are taken. The result is what Lampa's player expects: [{label, url}].
    function playerSubtitles(html, host) {
        var match = String(html).match(/\bsubtitle\s*:\s*(["'])(.*?)\1/);
        return match ? subtitleList(match[2], host) : [];
    }
    function hostMatches(hostname, host) {
        return hostname === host || hostname.slice(-(host.length + 1)) === '.' + host;
    }
    function subtitleList(value, host) {
        if (!value) return [];
        return String(value).split(',').map(function (part) {
            var item = part.match(/^\s*\[([^\]]+)\]\s*(https:\/\/\S+?)\s*$/);
            var address = item && absolute(item[2], 'https://' + host + '/');
            if (!address || !hostMatches(new URL(address).hostname, host) || !/\.(vtt|srt)(?:[?#]|$)/i.test(address)) return null;
            return {label: item[1].trim(), url: address};
        }).filter(Boolean);
    }
    // Which languages a list of subtitle files [{label, url}] really covers. A voice is described by what its files say, not by its name:
    // a track called "Субтитры (RU / UA)" is Russian only when it has no Ukrainian file.
    function subtitleLanguages(list) {
        var found = {ua: false, ru: false, en: false};
        (list || []).forEach(function (item) {
            var text = String((item && item.label) || '') + ' ' + String((item && item.url) || '').split('/').pop();
            if (/україн|ukrain|(?:^|[^a-z])ua(?:[^a-z]|$)/i.test(text)) found.ua = true;
            if (/росій|русск|russian|(?:^|[^a-z])ru(?:[^a-z]|$)/i.test(text)) found.ru = true;
            if (/англ|english|(?:^|[^a-z])en(?:[^a-z]|$)/i.test(text)) found.en = true;
        });
        return found;
    }
    // "укр., рос." for the languages worth naming; Russian only while the Russian switch is on.
    function languageNames(langs) {
        var names = [];
        if (langs && langs.ua) names.push('укр.');
        if (langs && langs.ru && russianEnabled()) names.push('рос.');
        if (langs && langs.en) names.push('англ.');
        return names;
    }
    // What the files of a voice's first episodes say, for the voice list: ' · субтитри: укр., рос.' or ''.
    function voiceSubtitleNote(voice) {
        var langs = {ua: false, ru: false, en: false};
        ((voice && voice.episodes) || []).slice(0, 3).forEach(function (episode) {
            var found = subtitleLanguages(episode && episode.subs);
            langs.ua = langs.ua || found.ua; langs.ru = langs.ru || found.ru; langs.en = langs.en || found.en;
        });
        var names = languageNames(langs);
        return names.length ? ' · субтитри: ' + names.join(', ') : '';
    }
    function ashdiMissing(html) { return String(html).indexOf('Файл не знайдено') !== -1; }
    function ashdiStream(url, success, failure) {
        function read(html, fail) {
            var match = String(html).match(/\bfile\s*:\s*(["'])(https:\/\/(?:[a-z0-9-]+\.)*ashdi\.vip\/[^"']+?\.m3u8[^"']*)\1/i);
            var stream = match && absolute(match[2], url);
            if (stream && hostMatches(new URL(stream).hostname, 'ashdi.vip') && media(stream)) success(stream, playerSubtitles(html, 'ashdi.vip'));
            else if (String(html).indexOf('Змініть країну перегляду') !== -1) fail('Ashdi не пускає країну цього сервера');
            else if (ashdiMissing(html)) fail('Ashdi більше не має цього файлу');
            else fail('на сторінці плеєра немає посилання на відео');
        }
        direct(url, {dataType: 'text', headers: {'Referer': HOME}}, function (html) {
            read(html, failure);
        }, function (e) {
            proxyEmbed(url, function (html) { read(html, failure); }, function (xhr) {
                failure(homeProxy() ? failureText(xhr, reason(e)) : (e === 'не Android' ? 'на цьому пристрої потрібен домашній проксі (Налаштування → ДубльUA)' : e));
            });
        });
    }
    // Direct request first (Android Lampa, home IP); the Netlify proxy is only a fallback.
    function fetchText(action, value, success, failure, scope) {
        var url = HOME + 'index.php?do=search&subaction=search&story=' + encodeURIComponent(value);
        direct(url, {dataType: 'text'}, function (html) {
            if (html && String(html).length) success(String(html));
            else proxyText(action, value, success, function (xhr) { failure(xhr, 'порожня відповідь'); }, scope);
        }, function (e) {
            proxyText(action, value, success, function (xhr) { failure(xhr, reason(e)); }, scope);
        }, scope);
    }
    function fetchPlaylist(url, success, failure, scope) {
        directPlaylist(url, success, function (e) {
            proxyPlaylist(url, success, function (xhr) { failure(xhr, reason(e)); }, scope);
        }, scope);
    }
    // ---- Second source: uafix.net --------------------------------------------------------------------------------------
    // Same idea as AniTube: the site's own search page, a show page that lists its seasons and episodes, one page per episode
    // with a player (zetvideo.net or Ashdi) whose .m3u8 address is plain text. No player script is run.
    var UAFIX = 'https://uafix.net';
    function uafixPage(value, pattern) {
        try {
            var page = new URL(value);
            return page.protocol === 'https:' && page.hostname === 'uafix.net' && !page.port && !page.search && !page.hash && pattern.test(page.pathname);
        } catch (e) { return false; }
    }
    function uafixShow(value) { return uafixPage(value, /^\/[a-z-]+\/[a-z0-9-]+\/$/); }
    function uafixAnyPage(value) { return uafixPage(value, /^\/[a-z-]+\/[a-z0-9-]+\/(?:season-\d+-episode-\d+\/)?$/); }
    function uafixCatalog(html) {
        var seen = {};
        return list(page(html), 'a.sres-wrap').map(function (card) {
            var url = absolute(card.getAttribute('href'), UAFIX + '/');
            var title = text(card.querySelector('h2')).replace(/\s+/g, ' ').trim();
            if (!uafixShow(url) || !title || seen[url]) return null;
            seen[url] = true;
            var desc = text(card.querySelector('.sres-desc')) || text(card);
            var year = (desc.match(/\b(19|20)\d\d\b/) || [])[0] || '';
            return {title: title, url: url, year: year, note: [year, 'UAflix'].filter(Boolean).join(' · ')};
        }).filter(Boolean);
    }
    // {seasonNumber: [{number, url}]}; a page with no episode links (a film) becomes one "Фільм" entry.
    function uafixSeasons(html, show) {
        var seasons = {}, seen = {}, pattern = /href=["'](https:\/\/uafix\.net\/[a-z-]+\/[a-z0-9-]+\/season-(\d+)-episode-(\d+)\/)["']/gi, match;
        var base = new URL(show).pathname;
        while ((match = pattern.exec(html))) {
            if (seen[match[1]] || new URL(match[1]).pathname.indexOf(base) !== 0) continue;
            seen[match[1]] = true;
            var season = parseInt(match[2], 10);
            (seasons[season] = seasons[season] || []).push({number: parseInt(match[3], 10), url: match[1]});
        }
        Object.keys(seasons).forEach(function (season) { seasons[season].sort(function (a, b) { return a.number - b.number; }); });
        return seasons;
    }
    // Every player of an episode page in the site's order: "Плеєр 1" is the voice-over, "Плеєр 2 (Субтитри)" the original with subtitles.
    function uafixPlayers(html) {
        var found = [], pattern = /<iframe\b[^>]*\bsrc=["'](https:\/\/(?:zetvideo\.net|ashdi\.vip)\/vod\/\d+)["']/gi, match;
        while ((match = pattern.exec(String(html)))) if (found.indexOf(match[1]) < 0) found.push(match[1]);
        return found;
    }
    function uafixPlayer(html) { return uafixPlayers(html)[0] || ''; }
    function uafixHeaders() {
        var headers = {'Referer': UAFIX + '/'}, cookie = uafixCookie();
        if (cookie) headers.Cookie = cookie;
        return headers;
    }
    function zetPage(value) {
        try {
            var page = new URL(value);
            return page.protocol === 'https:' && page.hostname === 'zetvideo.net' && !page.port && /^\/vod\/\d+$/.test(page.pathname);
        } catch (e) { return false; }
    }
    function proxyUafix(action, value, success, failure, scope) {
        var type = action === 'episode' ? 'json' : 'text';
        function viaWorker(onError, renewed) {
            if (scope && scope.closed) return;
            uafixEnsureLogin(function () {
                if (scope && scope.closed) return;
                var cookie = uafixCookie();
                // A stored cookie that stopped working (the page shows the sign-in form again, or an episode page has no player) is renewed once.
                function renewable() { return cookie && !renewed && uafixCredentials(); }
                function again() {
                    uafixClearCookie();
                    uafixLogin(function (ok) { if (ok) viaWorker(onError, true); else (onError || failure)(null, 'вхід в UAflix не вдався'); });
                }
                ajaxRetry({url: homeUrl(homeProxy(), 'uf/' + action, action === 'search' ? 'q' : 'url', value) + (cookie ? '&cookie=' + encodeURIComponent(cookie) : ''),
                    dataType: type, timeout: 25000, cache: false,
                    success: function (data) {
                        if (renewable() && type === 'text' && /name=["']login_password["']/.test(String(data))) return again();
                        success(data);
                    },
                    error: function (xhr, a, b) {
                        if (renewable() && action === 'episode' && xhr && xhr.status === 424) return again();
                        (onError || failure)(xhr, a, b);
                    }}, scope);
            });
        }
        // The home box goes first: it asks uafix from a Ukrainian address, which the Worker cannot.
        if (!boxAddress()) return viaWorker();
        var params = {};
        params[action === 'search' ? 'q' : 'url'] = value;
        boxRequest('uf/' + action, params, type, function (data) { boxNote = ''; success(data); }, function (xhr) {
            // The box's reason travels with the final failure itself (requests run side by side, so a shared variable would be overwritten).
            var note = boxNote = boxReason(xhr);
            viaWorker(function (xhr2, a, b) { try { xhr2.boxNote = note; } catch (e) {} failure(xhr2, a, b); });
        });
    }
    function uafixGet(action, value, success, failure, scope) {
        if (action !== 'search' && !uafixAnyPage(value)) return failure(null, 'некоректна адреса');
        var url = action === 'search' ? UAFIX + '/index.php?do=search&subaction=search&story=' + encodeURIComponent(value) : value;
        direct(url, {dataType: 'text', headers: uafixHeaders()}, function (html) { success(String(html)); }, function (e) {
            proxyUafix(action, value, success, function (xhr) { failure(xhr, reason(e)); }, scope);
        }, scope);
    }
    function uafixEpisodePlayer(url, success, failure, scope) {
        if (!uafixAnyPage(url)) return failure('некоректна адреса');
        direct(url, {dataType: 'text', headers: uafixHeaders()}, function (html) {
            var players = uafixPlayers(html);
            if (players.length) success(players); else failure('на сторінці серії немає плеєра');
        }, function (e) {
            proxyUafix('episode', url, function (data) {
                // The home box lists every player; the Worker and the bot only the first.
                var players = uafixPlayers(((data && data.players) || (data && data.player ? [data.player] : [])).map(function (src) { return '<iframe src="' + src + '">'; }).join(''));
                if (players.length) success(players); else failure('на сторінці серії немає плеєра');
            }, function (xhr) {
                // Off Ukrainian addresses uafix shows only a trailer instead of the player, so the relay finds no player on the page.
                if (!boxNote && !(xhr && xhr.boxNote) && xhr && /player_missing/.test(String(xhr.responseText || ''))) return failure('uafix показує плеєр лише на українських адресах, через проксі серія недоступна.' + boxHint());
                failure(failureText(xhr, reason(e)));
            }, scope);
        }, scope);
    }
    // Which of a season's episodes have the voice-over ("Плеєр 1") and which the subtitles: {episodeUrl: {voice, subs}}. Four pages at a time; an episode
    // whose page cannot be read is left out of the answer and so stays in the list.
    var UAFIX_PROBE_MAX = 40;
    function uafixProbe(episodes, done, parent, timeout) {
        var scope = {requests: []}, timer;
        var found = {}, next = 0, active = 0, finished = false;
        function stop() {
            finished = true;
            clearTimeout(timer);
            cancelRequests(scope);
        }
        function finish() {
            if (finished) return;
            stop();
            try { if (window.anitube_debug) console.log('AniTube uafix probe', JSON.stringify(found)); } catch (e) {}
            done(found);
        }
        function pump() {
            while (!finished && active < 4 && next < episodes.length) (function (episode) {
                active++;
                function over() { if (finished) return; if (--active === 0 && next >= episodes.length) finish(); else pump(); }
                uafixEpisodePlayer(episode.url, function (players) {
                    if (players.length > 1) { found[episode.url] = {voice: true, subs: true}; return over(); }
                    var one = players[0];
                    function seen(stream, subtitles) { found[episode.url] = (subtitles && subtitles.length) ? {voice: false, subs: true} : {voice: true, subs: false}; over(); }
                    if (zetPage(one)) zetStream(one, seen, over);
                    else if (ashdiPage(one)) ashdiStream(one, seen, over);
                    else over();
                }, function (why) {
                    // The page was read and carries no player at all (an episode listed before its release): not available in either voice.
                    if (/немає плеєра/.test(String(why))) found[episode.url] = {voice: false, subs: false};
                    over();
                }, scope);
            }(episodes[next++]));
            if (active === 0 && next >= episodes.length) finish();
        }
        timer = setTimeout(finish, timeout == null ? 1200 : timeout);
        trackRequest(parent, {abort: stop});
        pump();
    }
    function zetStream(url, success, failure) {
        function read(html) {
            var match = String(html).match(/\bfile\s*:\s*(["'])(https:\/\/(?:[a-z0-9-]+\.)*zetvideo\.net\/[^"']+?\.m3u8[^"']*)\1/i);
            var stream = match && absolute(match[2], url);
            if (stream && hostMatches(new URL(stream).hostname, 'zetvideo.net') && media(stream)) success(stream, playerSubtitles(html, 'zetvideo.net'));
            else failure('на сторінці плеєра немає посилання на відео');
        }
        direct(url, {dataType: 'text', headers: {'Referer': UAFIX + '/'}}, read, function (e) {
            proxyUafix('embed', url, read, function (xhr) { failure(failureText(xhr, reason(e))); });
        });
    }
    // kind: 'voice' (Плеєр 1, the Ukrainian voice-over) or 'subs' (Плеєр 2, the original with Ukrainian subtitles). Some episodes only have the
    // subtitles player; it is told apart by the subtitle file its page carries.
    function uafixStream(episodeUrl, kind, success, failure) {
        uafixEpisodePlayer(episodeUrl, function (players) {
            var two = players.length > 1, player = two && kind === 'subs' ? players[1] : players[0];
            function done(stream, subtitles) {
                var withSubs = !!(subtitles && subtitles.length);
                if (!two && kind === 'voice' && withSubs) return failure('у цієї серії ще немає озвучення, лише субтитри: обери «Українські субтитри» у чипі «Озвучення»');
                if (!two && kind === 'subs' && !withSubs) return failure('у цієї серії немає окремого плеєра з субтитрами');
                success(stream, subtitles);
            }
            if (zetPage(player)) zetStream(player, done, failure);
            else if (ashdiPage(player)) ashdiStream(player, done, failure);
            else failure('плеєр не підтримується');
        }, failure);
    }

    // UA Serials uses a DLE catalogue and exposes episode HLS playlists in its public HDVB iframe.
    var UASERIALS = 'https://uaserials.my';
    function uaserialPage(value, player) {
        try {
            var url = new URL(value);
            return url.protocol === 'https:' && url.hostname === (player ? 'hdvbua.pro' : 'uaserials.my') && !url.port &&
                (player ? /^\/embed\/\d{1,10}\/[a-f\d]{6,64}$/i.test(url.pathname) : /^\/\d{1,8}-[a-z0-9-]+\.html$/i.test(url.pathname));
        } catch (e) { return false; }
    }
    // Keep a standalone X/Х/Ікс meaningful: the common scorer drops one-letter words.
    function uaserialHasX(value) {
        return /(?:^|[^a-zа-яіїєґ0-9])(?:x|х|ікс|икс)(?=$|[^a-zа-яіїєґ0-9])/i.test(String(value || ''));
    }
    function uaserialGet(action, value, success, failure, scope) {
        if (action === 'search' && (!value || value.length > 200)) return failure(null, 'invalid_query');
        if (action !== 'search' && !uaserialPage(value, action === 'player')) return failure(null, 'invalid_page');
        function proxy() {
            var query = action === 'search' ? 'q=' + encodeURIComponent(value) : 'url=' + encodeURIComponent(value);
            ajaxScoped({url: homeProxy() + '/uaserials/' + action + '?' + query + (homeKey() ? '&key=' + encodeURIComponent(homeKey()) : ''), dataType: 'text', timeout: 20000, success: success, error: failure}, scope);
        }
        if (action !== 'player' && window.Lampa && Lampa.Platform && Lampa.Platform.is('android')) {
            var url = action === 'search' ? UASERIALS + '/index.php?do=search&subaction=search&story=' + encodeURIComponent(value) : value;
            direct(url, {dataType: 'text'}, success, proxy, scope);
        } else proxy();
    }
    function uaserialCatalog(html) {
        var doc = page(html), seen = {};
        return list(doc, '.short-item').map(function (card) {
            var link = card.querySelector('a[href]');
            if (!link) return null;
            var url = absolute(link.getAttribute('href'), UASERIALS);
            var poster = link.querySelector('img[alt]');
            var title = (text(card.querySelector('.th-title')) || (poster && poster.getAttribute('alt')) || '').replace(/\s+/g, ' ').trim();
            var original = text(card.querySelector('.th-title-oname'));
            if (!uaserialPage(url, false) || !title || seen[url]) return null;
            seen[url] = true;
            return {title: title, names: [title, original].filter(Boolean), url: url, note: text(card.querySelector('.short-label')), ref: {url: url}};
        }).filter(Boolean);
    }
    function uaserialMedia(url) {
        return /^https:\/\/(?:s\d+\.)?hdvbua\.pro\/[^\s]*\.m3u8(?:[?#]|$)/i.test(url || '');
    }
    function uaserialPlaylist(html) {
        var raw = String(html || ''), data;
        var direct = raw.match(/\bfile\s*:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/i);
        if (!direct) return null;
        var movie = jsString(direct[1]);
        if (uaserialMedia(movie)) return {1: [{label: 'Відео', episodes: [{title: 'Фільм', url: movie}]}]};
        try { data = JSON.parse(movie); } catch (e) { return null; }
        if (!Array.isArray(data)) return null;
        data = data.filter(function (entry) { return entry && typeof entry === 'object'; });
        function episodes(folder) {
            return (Array.isArray(folder) ? folder : []).map(function (episode, index) {
                if (!episode) return null;
                var url = absolute(episode.file, UASERIALS);
                return uaserialMedia(url) ? {title: episode.title || 'Серія ' + (index + 1), url: url} : null;
            }).filter(Boolean);
        }
        function voices(folder) {
            var plain = episodes(folder);
            if (plain.length) return [{label: 'Відео', episodes: plain}];
            return (Array.isArray(folder) ? folder : []).map(function (voice) {
                if (!voice) return null;
                var list = episodes(voice.folder);
                return list.length ? {label: voice.title || 'Відео', episodes: list} : null;
            }).filter(Boolean);
        }
        // A film's top-level files are translations, not numbered seasons.
        var films = data.filter(function (entry) { return uaserialMedia(entry.file); });
        if (films.length === data.length && films.length) {
            return {1: films.map(function (entry) {
                return {label: entry.title || 'Відео', episodes: [{title: 'Фільм', url: entry.file}]};
            })};
        }
        // Only an explicit season label can create a season. Voice folders without it share season 1.
        var numbered = data.filter(function (entry) { return /сезон|season/i.test(entry.title || '') && seasonNumberIn(entry.title); });
        if (!numbered.length) {
            var unnumbered = voices(data);
            return unnumbered.length ? {1: unnumbered} : {};
        }
        var seasons = {};
        numbered.forEach(function (entry) {
            var number = seasonNumberIn(entry.title), list = voices(entry.folder);
            if (list.length) seasons[number] = (seasons[number] || []).concat(list);
        });
        return seasons;
    }

    // ---- Eneyida (eneyida.tv) and Klon UA (klonua.com): DLE catalogues whose title page embeds a public player ------------------
    // Klon UA embeds Ashdi (read like any Ashdi page); Eneyida embeds HDVB, whose page states voices > seasons > episodes as plain JSON.
    // Nothing of either player is run, no header is made up: Android Lampa asks the sites itself, a TV asks the owner's Worker.
    var DLE_SITES = {
        eneyida: {host: 'eneyida.tv', name: 'Eneyida', page: /^\/\d{1,8}-[a-z0-9-]+\.html$/i},
        klon: {host: 'klonua.com', name: 'Klon UA', page: /^\/[a-z0-9-]+\/\d{1,8}-[a-z0-9-]+\.html$/i},
        // BambooUA (a Ukrainian fan-dub group): its title page states the voices and episodes as plain JSON with direct HLS addresses.
        bamboo: {host: 'bambooua.com', name: 'BambooUA', page: /^\/(?:dorama|cinema)\/\d{1,8}-[a-z0-9-]+\.html$/i}
    };
    function kodikEmbed(value) {
        try {
            var url = new URL(value);
            return url.protocol === 'https:' && url.hostname === 'kodikplayer.com' && !url.port && !url.search && !url.hash && /^\/(?:serial|video)\/\d{1,10}\/[a-f\d]{16,64}\/\d{3,4}p$/i.test(url.pathname);
        } catch (e) { return false; }
    }
    // Kodik: titles come from its official search API through the owner's Worker (the token is a Worker secret and is not in this file).
    // One API row is one voice-over (or the subtitles) of one season-title; the rows of one title are grouped into one search result.
    // Only serials are listed: Kodik's film pages use another player layout that is not verified.
    var KODIK_TITLE_TYPES = 'anime-serial,foreign-serial,cartoon-serial';
    function kodikQuery(params) {
        return Object.keys(params).filter(function (name) { return params[name] !== undefined && params[name] !== null && params[name] !== ''; })
            .map(function (name) { return encodeURIComponent(name) + '=' + encodeURIComponent(params[name]); }).join('&');
    }
    // Ids the card already carries are language independent, so they find the show whatever its name is.
    function kodikCardIds(movie) {
        var ids = [], imdb = String((movie && (movie.imdb_id || (movie.external_ids && movie.external_ids.imdb_id))) || ''), kinopoisk = String((movie && movie.kinopoisk_id) || '');
        if (/^tt\d{5,10}$/.test(imdb)) ids.push({imdb_id: imdb});
        if (/^\d{1,10}$/.test(kinopoisk)) ids.push({kinopoisk_id: kinopoisk});
        return ids;
    }
    function kodikSortRows(rows) {
        return rows.map(function (row, index) { return {row: row, index: index}; }).sort(function (x, y) {
            return (x.row.subtitles - y.row.subtitles) || (y.row.episodes - x.row.episodes) || (x.index - y.index);
        }).map(function (entry) { return entry.row; });
    }
    function kodikApiCatalog(data) {
        var groups = {}, order = [];
        ((data && data.results) || []).forEach(function (row) {
            if (!row || !/^serial-\d+$/.test(String(row.id || '')) || !row.title) return;
            var embedUrl = String(row.link || '');
            if (embedUrl.indexOf('//') === 0) embedUrl = 'https:' + embedUrl;
            if (!kodikEmbed(embedUrl)) return;
            var key = normalize(row.title) + '|' + (row.year || ''), group = groups[key];
            if (!group) {
                group = groups[key] = {title: shortName(row.title), names: unique([row.title, row.title_orig, row.other_title].filter(Boolean)), url: embedUrl,
                    year: String(row.year || ''), note: '', sure: false, ref: {rows: []}};
                order.push(key);
            }
            if (row.sure) group.sure = true;
            var translation = row.translation || {};
            if (group.ref.rows.some(function (old) { return old.embedUrl === embedUrl; })) return;
            group.ref.rows.push({embedUrl: embedUrl, label: String(translation.title || 'Kodik'), subtitles: translation.type === 'subtitles' ? 1 : 0, episodes: parseInt(row.episodes_count, 10) || 0});
        });
        return order.map(function (key) {
            var group = groups[key];
            group.ref.rows = kodikSortRows(group.ref.rows);
            group.url = group.ref.rows[0].embedUrl;
            group.note = [group.year, 'Kodik · озвучень: ' + group.ref.rows.length].filter(Boolean).join(' · ');
            return group;
        });
    }
    function kodikPageData(html, playerUrl) {
        var doc = page(html), paramsMatch = String(html || '').match(/\bvar\s+urlParams\s*=\s*((?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))\s*;/);
        if (!paramsMatch || !kodikEmbed(playerUrl)) return {};
        var params;
        try { params = JSON.parse(jsString(paramsMatch[1])); } catch (e) { return {}; }
        if (!params || typeof params !== 'object' || !params.d || !params.d_sign || !params.pd || !params.pd_sign) return {};
        var seasonOptions = list(doc, '.serial-seasons-box option[data-serial-id][data-serial-hash]'), seasons = {};
        seasonOptions.forEach(function (option) {
            var number = parseInt(option.getAttribute('value'), 10);
            if (!number || number > 999) return;
            var block = doc.querySelector('.series-options .season-' + number);
            var episodes = list(block || doc.querySelector('.serial-series-box'), 'option[data-id][data-hash]').map(function (episode) {
                var id = episode.getAttribute('data-id'), hash = episode.getAttribute('data-hash'), title = episode.getAttribute('data-title') || text(episode);
                if (!/^\d{1,12}$/.test(id || '') || !/^[a-f\d]{16,64}$/i.test(hash || '')) return null;
                var episodeNumber = parseInt(episode.getAttribute('value'), 10);
                if (!episodeNumber || episodeNumber > 9999) return null;
                return {title: title || 'Серія', url: playerUrl + '#s' + number + '-' + id,
                    ref: {kind: 'seria', id: id, embedUrl: playerUrl, season: number, number: episodeNumber}};
            }).filter(Boolean);
            if (!episodes.length) return;
            var label = option.getAttribute('data-translation-title') || params.translationTitle || 'Kodik';
            seasons[number] = [{label: label, player: 'Kodik', episodes: episodes}];
        });
        // Film pages use a separate Kodik player layout; do not guess their IDs from a serial page.
        return {seasons: seasons, selected: parseInt((doc.querySelector('.serial-seasons-box option[selected]') || {}).value, 10) || 1};
    }
    // Kodik allows a free show only in its own web player (it carries the ads that pay for the traffic), so the player page is opened as it is.
    // The season and episode go in the address; the plugin never asks Kodik for a direct stream address.
    function kodikIframeUrl(ref) {
        if (!ref || !kodikEmbed(ref.embedUrl) || !(ref.season > 0) || !(ref.number > 0)) return '';
        return ref.embedUrl + '?season=' + ref.season + '&episode=' + ref.number + '&hide_selectors=true&hide_resume_button=true';
    }
    function kodikOnlinePlugins() {
        if (!Lampa.Component || typeof Lampa.Component.get !== 'function') return [];
        return [
            {title: 'Z01 Online', component: 'lampac_z'},
            {title: 'BWA Online', component: 'bwa_online'}
        ].filter(function (plugin) { return typeof Lampa.Component.get(plugin.component) === 'function'; });
    }
    function openKodikOnline(plugin, movie) {
        var title = movie.title || movie.name || '';
        Lampa.Activity.push({
            url: '', title: plugin.title, component: plugin.component,
            search: title, search_one: title, search_two: movie.original_title || movie.original_name || '',
            movie: Object.assign({}, movie), page: 1, clarification: false
        });
    }
    // Kodik's own player in a full-screen frame. Kodik's player API (postMessage) tells the page the time, the episode and the end of the video
    // and accepts play / pause / seek, so the remote works through Lampa: OK pauses or starts, left / right seek by ten seconds, Back closes.
    // The first start needs a real user action inside the player (Kodik's rule); the OK key sends `play`, and a click or touch works as well.
    var kodikFrame = null;
    function formatClock(seconds) {
        var total = Math.max(0, Math.floor(Number(seconds) || 0));
        var h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
        var mm = (h && m < 10 ? '0' : '') + m, ss = (s < 10 ? '0' : '') + s;
        return h ? h + ':' + mm + ':' + ss : mm + ':' + ss;
    }
    function kodikFrameClose() {
        var frame = kodikFrame;
        if (!frame) return;
        kodikFrame = null;
        window.removeEventListener('message', frame.listener);
        clearTimeout(frame.hintTimer);
        clearTimeout(frame.hudTimer);
        if (frame.node && frame.node.parentNode) frame.node.parentNode.removeChild(frame.node);
        try { if (window.Lampa && Lampa.Controller && Lampa.Controller.remove) Lampa.Controller.remove('anitube_kodik'); } catch (e) {}
        if (frame.handlers.onClose) frame.handlers.onClose(frame.state);
    }
    function kodikFrameOpen(url, handlers) {
        kodikFrameClose();
        var node = document.createElement('div'), iframe = document.createElement('iframe'), hint = document.createElement('div'), hud = document.createElement('div');
        node.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:1000;background:#000';
        iframe.setAttribute('allow', 'autoplay *; fullscreen *');
        iframe.setAttribute('allowfullscreen', 'true');
        iframe.setAttribute('frameborder', '0');
        iframe.style.cssText = 'width:100%;height:100%;border:0;display:block';
        hint.textContent = 'ОК — пауза / відтворення · ← → — перемотка 10 с · Назад — закрити';
        hint.style.cssText = 'position:absolute;left:0;right:0;bottom:2%;text-align:center;color:#fff;font-size:1.3em;text-shadow:0 0 4px #000;pointer-events:none';
        hud.style.cssText = 'position:absolute;left:50%;top:7%;transform:translateX(-50%);padding:.5em 1.2em;border-radius:1.4em;background:rgba(11,13,18,.82);color:#fff;font-size:1.35em;font-weight:700;pointer-events:none;display:none';
        iframe.src = url;
        node.appendChild(iframe); node.appendChild(hint); node.appendChild(hud); document.body.appendChild(node);
        var state = {time: 0, duration: 0, playing: false, started: false};
        function showHud(label, targetTime) {
            var t = targetTime != null ? targetTime : state.time;
            var clock = state.duration > 0 ? formatClock(t) + ' / ' + formatClock(state.duration) : (t > 0 ? formatClock(t) : '');
            hud.textContent = label + (clock ? ' · ' + clock : '');
            hud.style.display = 'block';
            if (kodikFrame) {
                clearTimeout(kodikFrame.hudTimer);
                kodikFrame.hudTimer = setTimeout(function () { hud.style.display = 'none'; }, 2400);
            }
        }
        function send(value) { try { iframe.contentWindow.postMessage({key: 'kodik_player_api', value: value}, '*'); } catch (e) {} }
        function listener(event) {
            if (event.source !== iframe.contentWindow || !event.data || typeof event.data.key !== 'string' || event.data.key.indexOf('kodik_player_') !== 0) return;
            var value = event.data.value;
            switch (event.data.key) {
                case 'kodik_player_play': case 'kodik_player_video_started': state.playing = true; state.started = true; break;
                case 'kodik_player_pause': state.playing = false; break;
                case 'kodik_player_duration_update': if (+value > 0) state.duration = +value; break;
                case 'kodik_player_time_update': case 'kodik_player_time':
                    if (+value >= 0) { state.time = +value; if (handlers.onTime) handlers.onTime(state.time, state.duration); }
                    break;
                case 'kodik_player_seek': if (value && +value.time >= 0) state.time = +value.time; break;
                case 'kodik_player_current_episode': if (value && handlers.onEpisode) { state.time = 0; handlers.onEpisode(+value.season || 0, +value.episode || 0); } break;
                case 'kodik_player_video_ended': state.playing = false; if (handlers.onEnded) handlers.onEnded(); break;
            }
        }
        window.addEventListener('message', listener);
        kodikFrame = {node: node, listener: listener, handlers: handlers, state: state, send: send, hudTimer: null, hintTimer: setTimeout(function () { hint.style.display = 'none'; }, 9000)};
        // The remote: Lampa's controller owns the keys, the player (another origin) gets commands.
        try {
            Lampa.Controller.add('anitube_kodik', {
                toggle: function () {},
                enter: function () {
                    if (!state.started || !state.playing) { send({method: 'play'}); showHud('Відтворення'); }
                    else { send({method: 'pause'}); showHud('Пауза'); }
                },
                left: function () { var t = Math.max(0, state.time - 10); send({method: 'seek', seconds: t}); showHud('-10 с', t); },
                right: function () { var t = state.time + 10; send({method: 'seek', seconds: t}); showHud('+10 с', t); },
                up: function () {}, down: function () {},
                back: kodikFrameClose
            });
            Lampa.Controller.toggle('anitube_kodik');
        } catch (e) {}
        return kodikFrame;
    }

    // Search and the player page go through the owner's Worker (the API token lives there); Android can also read the public player page directly.
    function kodikRequest(action, args, success, failure, scope) {
        args = args || {};
        var android = !!(window.Lampa && Lampa.Platform && Lampa.Platform.is('android'));
        var dataType = action === 'embed' ? 'text' : 'json';
        function fail(xhr) { if (failure) failure(xhr); }
        if (action === 'api' && !args.query) return fail(null);
        if (action === 'embed' && !kodikEmbed(args.url)) return fail(null);
        if (action !== 'api' && action !== 'embed') return fail(null);
        if (android && action === 'embed') return direct(args.url, {dataType: 'text', headers: {'Referer': ''}}, success, fail, scope);
        var keyQuery = homeKey() ? 'key=' + encodeURIComponent(homeKey()) : '';
        var query = action === 'api' ? args.query : 'url=' + encodeURIComponent(args.url);
        return ajaxRetry({url: homeProxy() + '/kodik/' + action + '?' + query + (keyQuery ? '&' + keyQuery : ''), dataType: dataType, timeout: 25000, cache: false, success: success, error: fail}, scope);
    }
    function dleOwn(site, value) {
        try {
            var url = new URL(value), rule = DLE_SITES[site];
            return !!rule && url.protocol === 'https:' && url.hostname === rule.host && !url.port && !url.search && !url.hash && rule.page.test(url.pathname);
        } catch (e) { return false; }
    }
    function hdvbEmbed(value) {
        try {
            var url = new URL(value);
            return url.protocol === 'https:' && url.hostname === 'hdvbua.pro' && !url.port && !url.search && !url.hash && /^\/(?:embd|vid)\/\d{1,10}$/.test(url.pathname);
        } catch (e) { return false; }
    }
    function dleGet(site, action, value, success, failure, scope) {
        var rule = DLE_SITES[site];
        if (!rule) return failure(null, 'invalid_site');
        if (action === 'search' && (!value || value.length > 200)) return failure(null, 'invalid_query');
        if (action === 'page' && !dleOwn(site, value)) return failure(null, 'invalid_page');
        if (action === 'player' && !hdvbEmbed(value)) return failure(null, 'invalid_player');
        var address = action === 'search' ? 'https://' + rule.host + '/index.php?do=search&subaction=search&story=' + encodeURIComponent(value) : value;
        function viaWorker(error) {
            ajaxRetry({url: homeProxy() + '/dle/' + site + '/' + action + '?' + (action === 'search' ? 'q=' : 'url=') + encodeURIComponent(value) +
                (homeKey() ? '&key=' + encodeURIComponent(homeKey()) : ''), dataType: 'text', timeout: 25000, cache: false, success: success, error: error || failure}, scope);
        }
        // Without a Referer: a search or a page needs none, and none is made up.
        direct(address, {dataType: 'text', headers: {'Referer': ''}}, function (html) { success(String(html)); }, function () { viaWorker(); }, scope);
    }
    function dleCatalog(site, html) {
        var doc = page(html), seen = {}, base = 'https://' + DLE_SITES[site].host + '/', eneyida = site === 'eneyida';
        if (site === 'bamboo') return bambooCatalog(doc, base);
        return list(doc, eneyida ? 'article.short' : '.short-news__small-card').map(function (card) {
            var link = card.querySelector(eneyida ? 'a.short_title' : 'a.card-link__style');
            if (!link) return null;
            var url = absolute(link.getAttribute('href'), base);
            var raw = text(eneyida ? link : card.querySelector('.card-link__text')).replace(/\s+/g, ' ').trim();
            if (!dleOwn(site, url) || !raw || seen[url]) return null;
            seen[url] = true;
            var parts = raw.split(/\s+\/\s+/).map(function (part) { return part.trim(); }).filter(Boolean);
            var info = text(card.querySelector(eneyida ? '.short_subtitle' : '.card-module__subscribe')).replace(/\s+/g, ' ').trim();
            var year = (info.match(/\b(?:19|20)\d\d\b/) || [])[0] || '';
            // Eneyida writes "2023 • Sôsô no Furîren": the original name follows the bullet.
            var original = eneyida ? info.replace(/^\s*(?:19|20)\d\d\s*[\u2022&]*\s*(?:bull;)?\s*/, '').trim() : '';
            var count = eneyida ? text(card.querySelector('.metaBottom')).replace(/\s+/g, ' ').trim() : '';
            return {title: shortName(parts[0]), names: parts.concat(original ? [original] : []), url: url, year: year,
                note: [year, count || (eneyida ? '' : info.replace(/,?\s*(?:19|20)\d\d\s*рік/, ''))].filter(Boolean).join(' · '), ref: {url: url}};
        }).filter(Boolean);
    }
    // BambooUA result cards: <article class="swiper-slide"> with the Ukrainian title (h2.label-3), the kinds (.year, not a year) and a.link-title.
    // The address slug is often the English title, so it is kept as one more name for matching.
    function bambooCatalog(doc, base) {
        var seen = {};
        return list(doc, 'article.swiper-slide').map(function (card) {
            var link = card.querySelector('a.link-title');
            if (!link) return null;
            var url = absolute(link.getAttribute('href'), base), title = text(card.querySelector('.label-3')).replace(/\s+/g, ' ').trim();
            if (!dleOwn('bamboo', url) || !title || seen[url]) return null;
            seen[url] = true;
            var parts = title.split(/\s+\/\s+/).map(function (part) { return part.trim(); }).filter(Boolean);
            var slug = (url.match(/\/\d+-([a-z0-9-]+)\.html$/i) || [])[1] || '';
            var kinds = text(card.querySelector('.year')).replace(/\s+/g, ' ').split('/').map(function (part) { return part.trim(); }).filter(Boolean).slice(0, 3).join(' / ');
            return {title: shortName(parts[0]), names: parts.concat(slug ? [slug.replace(/-/g, ' ')] : []), url: url, year: '', note: kinds, ref: {url: url}};
        }).filter(Boolean);
    }
    // The page keeps "const playlist = [...]" as plain JSON; this reads that array without running anything.
    function bambooPlaylist(html) {
        var source = String(html), start = source.search(/\bconst\s+playlist\s*=\s*\[/);
        if (start < 0) return null;
        start = source.indexOf('[', start);
        var depth = 0, quoted = false, escaped = false;
        for (var i = start; i < source.length; i++) {
            var c = source.charAt(i);
            if (quoted) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === '"') quoted = false; continue; }
            if (c === '"') quoted = true;
            else if (c === '[') depth++;
            else if (c === ']' && --depth === 0) {
                try { var data = JSON.parse(source.slice(start, i + 1)); return Array.isArray(data) ? data : null; } catch (e) { return null; }
            }
        }
        return null;
    }
    function bambooMedia(value) {
        try {
            var url = new URL(value);
            return url.protocol === 'https:' && (url.hostname === 'bambooua.com' || /\.bambooua\.com$/.test(url.hostname)) && !url.port && media(String(value));
        } catch (e) { return false; }
    }
    // Voices > episodes of the site's own player. Episodes "for subscribers" are only a placeholder clip (be_sponsors.mp4): they are skipped, never played.
    function bambooSeasons(html) {
        var data = bambooPlaylist(html), locked = 0;
        if (!data) return {seasons: {}, locked: 0};
        function keep(entries) {
            return (entries || []).filter(function (entry) { return entry && typeof entry === 'object'; }).map(function (entry) {
                if (entry.folder) return {title: entry.title, folder: keep(entry.folder)};
                var file = String(entry.file || '');
                if (/be_sponsors|підписник/i.test(file + ' ' + String(entry.title || ''))) { locked++; return null; }
                return bambooMedia(file) ? {title: entry.title, file: file} : null;
            }).filter(Boolean);
        }
        var seasons = voiceSeasons(keep(data));
        // The Ukrainian dub is listed before the subtitles.
        Object.keys(seasons).forEach(function (number) {
            seasons[number].sort(function (a, b) { return (/дубляж|озвуч/i.test(a.label) ? 0 : 1) - (/дубляж|озвуч/i.test(b.label) ? 0 : 1); });
        });
        return {seasons: seasons, locked: locked};
    }
    // A title whose files live on Ashdi lists every voice of that player: only the ones the group itself uploaded are wanted.
    function bambooOwnVoices(found) {
        var kept = {}, any = false;
        Object.keys(found || {}).forEach(function (number) {
            var voices = found[number].filter(function (voice) { return /bambooua/i.test(voice.label); });
            if (voices.length) { kept[number] = voices; any = true; }
        });
        return any ? kept : found;
    }

    // The first player of a title page that can be read: Ashdi (serial or film page) before HDVB.
    function dlePlayers(html) {
        var found = [], pattern = /\b(?:data-src|src)=["'](https:\/\/(?:ashdi\.vip\/(?:serial|vod)\/\d{1,10}(?=[?"'])|hdvbua\.pro\/(?:embd|vid)\/\d{1,10}(?=["'])))(?:\?[^"']*)?["']/gi, match; // HDVB's "?tr=1" iframe is a trailer: not matched
        while ((match = pattern.exec(String(html)))) if (found.indexOf(match[1]) < 0) found.push(match[1]);
        return found.sort(function (a, b) { return (/ashdi/.test(a) ? 0 : 1) - (/ashdi/.test(b) ? 0 : 1); });
    }
    // voices > seasons > episodes (or voices > files for a film) as {seasonNumber: [{label, episodes}]}.
    function playlistSeasons(data) {
        var films = (data || []).filter(function (entry) { return entry && entry.file && media(String(entry.file)); });
        if (films.length && films.length === data.length) {
            return {1: films.map(function (entry) {
                return {label: String(entry.title || '').replace(/\s*\|\s*/g, ' · ').replace(/\s+/g, ' ').trim() || 'Відео',
                    episodes: [{title: 'Фільм', url: String(entry.file), subs: subtitleList(entry.subtitle, 'ashdi.vip')}]};
            })};
        }
        return voiceSeasons(data || []);
    }
    // HDVB player page: a quoted JSON string in "file: '[...]'" (a single quoted media address means one film).
    function hdvbSeasons(html) {
        var match = String(html).match(/\bfile\s*:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/i);
        if (!match) return {};
        var value = jsString(match[1]);
        if (media(value) && /^https:\/\/(?:s\d+\.)?hdvbua\.pro\//i.test(value)) return {1: [{label: 'Відео', episodes: [{title: 'Фільм', url: value, subs: []}]}]};
        var data;
        try { data = JSON.parse(value); } catch (e) { return {}; }
        return Array.isArray(data) ? playlistSeasons(data) : {};
    }

    // ---- UAFilms: a public catalogue (films.aartzz.pp.ua) that names, by the card's TMDB number, the players of one episode ------------
    // It is used only for that mapping: the Ashdi / zetvideo (UAflix) / Moon page is then read by the same code as everywhere else, and
    // the video comes straight from the hosting, not through UAFilms. Anonymous clients prove a small piece of work (SHA-256 with N
    // leading zeros), exactly as the catalogue's own Lampa client does; the token lives 14 minutes.
    var UAFILMS = 'https://films.aartzz.pp.ua';
    var SHA_K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
        0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
        0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
        0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    // SHA-256 of an ASCII string as hex; plain ES5, because crypto.subtle is missing on older TVs and outside https pages.
    function sha256(text) {
        var bytes = [], i, j;
        for (i = 0; i < text.length; i++) bytes.push(text.charCodeAt(i) & 255);
        var bits = bytes.length * 8;
        bytes.push(0x80);
        while (bytes.length % 64 !== 56) bytes.push(0);
        for (i = 7; i >= 0; i--) bytes.push(i > 3 ? 0 : (bits >>> (i * 8)) & 255);
        var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], w = new Array(64);
        for (i = 0; i < bytes.length; i += 64) {
            for (j = 0; j < 16; j++) w[j] = (bytes[i + j * 4] << 24) | (bytes[i + j * 4 + 1] << 16) | (bytes[i + j * 4 + 2] << 8) | bytes[i + j * 4 + 3];
            for (j = 16; j < 64; j++) {
                var a0 = w[j - 15], a1 = w[j - 2];
                var s0 = ((a0 >>> 7) | (a0 << 25)) ^ ((a0 >>> 18) | (a0 << 14)) ^ (a0 >>> 3);
                var s1 = ((a1 >>> 17) | (a1 << 15)) ^ ((a1 >>> 19) | (a1 << 13)) ^ (a1 >>> 10);
                w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
            }
            var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
            for (j = 0; j < 64; j++) {
                var t1 = (k + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + SHA_K[j] + w[j]) | 0;
                var t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
                k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
            }
            h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
            h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + k) | 0;
        }
        return h.map(function (v) { return ('00000000' + (v >>> 0).toString(16)).slice(-8); }).join('');
    }
    var uafilmsPow = null, uafilmsPowWaiting = null, uafilmsCache = {}, uafilmsWaiting = {}, uafilmsPause = null;
    var UAFILMS_PAUSE_KEY = 'anitube_uafilms_pause';
    function uafilmsBlocked() {
        if (!uafilmsPause) {
            try { uafilmsPause = Lampa.Storage.get(UAFILMS_PAUSE_KEY, {}) || {}; } catch (e) { uafilmsPause = {}; }
        }
        return uafilmsPause.until > Date.now() && typeof uafilmsPause.why === 'string' ? uafilmsPause.why : '';
    }
    function uafilmsError(xhr, phase) {
        var status = xhr && xhr.status || 0, data = xhr && xhr.responseJSON, now = Date.now();
        var body = xhr && xhr.responseText || '';
        if (!data) { try { data = JSON.parse(body); } catch (e) {} }
        var error = data && data.error || {}, code = typeof error === 'string' ? error : error.code;
        var banned = code === 'IP_TEMPORARILY_BANNED';
        var signature = status === 403 && /browser_signature_banned|\berror(?:\s+code\s*:?)?\s*1010\b/i.test(body);
        if (banned || status === 429 || code === 'RATE_LIMIT_EXCEEDED' || signature) {
            var retryAfter = xhr && xhr.getResponseHeader && xhr.getResponseHeader('Retry-After');
            var retryAt = retryAfter && /^\d+$/.test(retryAfter) ? now + Number(retryAfter) * 1000 : Date.parse(retryAfter || '');
            var until = error.bannedUntil || error.retryAt || (data && (data.bannedUntil || data.retryAt));
            if (typeof until === 'number' && until < 100000000000) until *= 1000;
            if (typeof until === 'string') until = Date.parse(until);
            var seconds = error.retryAfter || (data && data.retryAfter);
            seconds = typeof seconds === 'number' || typeof seconds === 'string' ? Number(seconds) || 0 : 0;
            var duration = banned ? String(error.message || '') : '';
            var hours = Number((duration.match(/(\d+)\s*год/i) || [])[1]) || 0;
            var minutes = Number((duration.match(/(\d+)\s*хв/i) || [])[1]) || 0;
            var delay = Math.max((hours * 60 + minutes) * 60000, seconds * 1000, retryAt > now ? retryAt - now : 0, until > now ? until - now : 0);
            if (!isFinite(delay) || !delay) delay = (banned || signature ? 30 : 1) * 60000;
            var why = signature ? 'Cloudflare відхилив цей клієнт (1010)' : banned ? 'тимчасове блокування адреси' : 'перевищено ліміт запитів';
            var pause = {until: now + delay, why: why + ', зачекай приблизно ' + Math.ceil(delay / 60000) + ' хв'};
            if (!uafilmsPause || !(uafilmsPause.until >= pause.until)) uafilmsPause = pause;
            if (banned) {
                try { Lampa.Storage.set(UAFILMS_PAUSE_KEY, uafilmsPause, true); } catch (e) {}
            }
            return {why: uafilmsPause.why};
        }
        if (browserChallenge(body)) return {why: 'Cloudflare вимагає перевірку браузера'};
        if (status === 403 && !code) return {why: 'доступ відхилено (HTTP 403)'};
        if (code === 'VERIFICATION_REQUIRED' || (status === 401 && (code === 'INVALID_TOKEN' || !code))) {
            return {verify: phase === 'каталог', why: 'потрібна перевірка доступу'};
        }
        if (status === 404) return {why: 'для цієї картки немає джерел (HTTP 404)'};
        return {why: phase + ': ' + (status === 200 ? 'некоректна відповідь' : status ? 'HTTP ' + status : 'немає відповіді')};
    }
    function uafilmsSubscribe(group, success, failure) {
        var listener = {success: success, failure: failure, active: true};
        group.listeners.push(listener);
        return function () {
            listener.active = false;
            var index = group.listeners.indexOf(listener);
            if (index >= 0) group.listeners.splice(index, 1);
            if (!group.listeners.length && group.active) group.stop();
        };
    }
    function uafilmsGroup(remove) {
        var group = {active: true, listeners: [], requests: [], timer: null, cancelToken: null};
        group.stop = function () {
            group.active = false;
            remove();
            clearTimeout(group.timer);
            if (group.cancelToken) group.cancelToken();
            group.requests.forEach(function (xhr) { if (xhr && xhr.abort) xhr.abort(); });
        };
        group.done = function (value, why) {
            if (!group.active) return;
            group.active = false;
            remove();
            clearTimeout(group.timer);
            group.listeners.splice(0).forEach(function (listener) {
                if (!listener.active) return;
                if (why) listener.failure(why); else listener.success(value);
            });
        };
        return group;
    }
    function uafilmsToken(success, failure) {
        var now = Date.now();
        var blocked = uafilmsBlocked();
        if (blocked) return failure(blocked);
        if (!uafilmsPow) { try { uafilmsPow = Lampa.Storage.get('anitube_uafilms_pow', '') || null; } catch (e) {} }
        if (uafilmsPow && uafilmsPow.token && uafilmsPow.exp > now + 30000) return success(uafilmsPow.token);
        if (uafilmsPowWaiting) return uafilmsSubscribe(uafilmsPowWaiting, success, failure);
        var group = uafilmsPowWaiting = uafilmsGroup(function () { uafilmsPowWaiting = null; });
        var cancel = uafilmsSubscribe(group, success, failure);
        function done(token, why) {
            if (!group.active) return;
            if (token) {
                uafilmsPow = {token: token, exp: Date.now() + 840000};
                try { Lampa.Storage.set('anitube_uafilms_pow', uafilmsPow, true); } catch (e) {}
            }
            group.done(token, why);
        }
        group.requests.push($.ajax({url: UAFILMS + '/api/challenge', dataType: 'json', timeout: 10000, cache: false, success: function (task) {
            if (!group.active) return;
            if (!task || typeof task.salt !== 'string' || !task.salt || task.salt.length > 128 || typeof task.signature !== 'string' ||
                !isFinite(task.timestamp) || task.difficulty % 1 !== 0 || !(task.difficulty >= 1 && task.difficulty <= 6)) return done('', 'некоректне завдання перевірки');
            var zeros = new Array(task.difficulty + 1).join('0'), nonce = 0, started = Date.now();
            (function step() {
                if (!group.active) return;
                if (Date.now() - started >= 10000) return done('', 'перевірка триває задовго');
                // Bound the CPU slice by time so the remote remains responsive on older TVs.
                for (var slice = Date.now(), stop = nonce + 512; nonce < stop && Date.now() - slice < 8; nonce++) {
                    if (sha256(task.salt + ':' + nonce).indexOf(zeros) === 0) {
                        var answer = {salt: task.salt, nonce: nonce, timestamp: task.timestamp, signature: task.signature};
                        return group.requests.push($.ajax({url: UAFILMS + '/api/challenge/verify', type: 'POST', contentType: 'application/json', data: JSON.stringify(answer),
                            dataType: 'json', timeout: 10000, success: function (reply) {
                                if (reply && reply.success === true && typeof reply.token === 'string' && reply.token) done(reply.token);
                                else done('', 'сервер не підтвердив перевірку');
                            }, error: function (xhr) {
                                if (group.active) done('', uafilmsError(xhr, 'підтвердження перевірки').why);
                            }}));
                    }
                }
                group.timer = setTimeout(step, 0);
            })();
        }, error: function (xhr) { if (group.active) done('', uafilmsError(xhr, 'початок перевірки').why); }}));
        return cancel;
    }
    // One shared OMSS request per film/episode. Consumers can leave independently.
    function uafilmsSources(tmdb, season, episode, success, failure) {
        var path = season ? '/v1/tv/' + encodeURIComponent(tmdb) + '/seasons/' + season + '/episodes/' + episode : '/v1/movies/' + encodeURIComponent(tmdb);
        var cached = uafilmsCache[path], blocked = uafilmsBlocked();
        if (cached && cached.until > Date.now()) return success(cached.list);
        if (blocked) return failure(blocked);
        if (uafilmsWaiting[path]) return uafilmsSubscribe(uafilmsWaiting[path], success, failure);
        var group = uafilmsWaiting[path] = uafilmsGroup(function () { delete uafilmsWaiting[path]; });
        var cancel = uafilmsSubscribe(group, success, failure);
        function accept(data, partial) {
            if (!group.active) return;
            if (!data || !Array.isArray(data.sources)) return group.done(null, 'каталог повернув некоректний список джерел');
            var list = uafilmsVariants(data);
            var now = Date.now(), until = now + (list.length ? (partial ? 120000 : 600000) : 30000);
            var expiry = typeof data.expiresAt === 'string' ? Date.parse(data.expiresAt) : NaN;
            if (!isNaN(expiry)) until = Math.min(expiry, until);
            Object.keys(uafilmsCache).forEach(function (key) { if (uafilmsCache[key].until <= now) delete uafilmsCache[key]; });
            if (until > now) {
                var keys = Object.keys(uafilmsCache);
                if (keys.length >= 96) delete uafilmsCache[keys[0]];
                uafilmsCache[path] = {until: until, list: list};
            }
            group.done(list);
        }
        // The catalogue's own Lampa client reads the answer as a stream (sse=1): every player arrives as soon as it is ready. A plain GET
        // waits for ALL of them, and one stuck player (observed: no answer for 60 s) leaves the whole card without sources.
        function streamSources(token, retried) {
            if (!group.active) return;
            var pause = uafilmsBlocked();
            if (pause) return group.done(null, pause);
            var stream = null, sources = [], over = false, quiet = null, cap = null;
            function close() {
                over = true;
                clearTimeout(quiet);
                clearTimeout(cap);
                if (stream) { try { stream.close(); } catch (e) {} }
            }
            group.requests.push({abort: close});
            function finish(partial) {
                if (over) return;
                close();
                accept({sources: sources}, partial);
            }
            // No event at all: Cloudflare/ban/token answers cannot be read from an EventSource, so ask once with a plain request.
            function fallback() {
                if (over) return;
                close();
                fetchSources(token, retried);
            }
            try { stream = new EventSource(UAFILMS + path + '?platform=tv&sse=1&pow_token=' + encodeURIComponent(token)); } catch (e) { return fetchSources(token, retried); }
            cap = setTimeout(function () {
                if (over) return;
                if (sources.length) finish(true);
                else { close(); group.done(null, 'каталог не відповів вчасно'); }
            }, 20000);
            stream.addEventListener('provider', function (event) {
                if (over) return;
                var data;
                try { data = JSON.parse(event.data); } catch (e) { return; }
                if (data && Array.isArray(data.sources)) sources = sources.concat(data.sources);
                clearTimeout(quiet);
                // Something usable is in hand: give the slower players a few seconds, then stop waiting for the rest.
                if (uafilmsVariants({sources: sources}).length) quiet = setTimeout(function () { finish(true); }, 4000);
            });
            stream.addEventListener('complete', function () { finish(false); });
            stream.addEventListener('error', function () {
                if (over) return;
                if (sources.length) finish(true);
                else fallback();
            });
        }
        function fetchSources(token, retried) {
            if (!group.active) return;
            var pause = uafilmsBlocked();
            if (pause) return group.done(null, pause);
            group.requests.push($.ajax({url: UAFILMS + path + '?platform=tv&pow_token=' + encodeURIComponent(token), dataType: 'json', timeout: 30000, cache: false,
                success: function (data) { accept(data, false); },
                error: function (xhr) {
                    if (!group.active) return;
                    var err = uafilmsError(xhr, 'каталог');
                    if (err.verify && !retried) {
                        if (uafilmsPow && uafilmsPow.token === token) {
                            uafilmsPow = null;
                            try { Lampa.Storage.set('anitube_uafilms_pow', '', true); } catch (e) {}
                        }
                        return authorize(true);
                    }
                    group.done(null, err.why);
                }}));
        }
        function authorize(retried) {
            var previous = group.cancelToken;
            var cancelToken = uafilmsToken(function (token) { (typeof EventSource === 'function' ? streamSources : fetchSources)(token, retried); }, function (why) { group.done(null, why); });
            if (typeof cancelToken === 'function' && group.cancelToken === previous) group.cancelToken = cancelToken;
        }
        authorize(false);
        return cancel;
    }
    // Players this plugin reads itself come first: Ashdi and zetvideo by number, Moon by its page (the video then comes straight from the hosting).
    // Every other player of the catalogue (Tortuga, Fenix, UFDub, ...) is offered as the catalogue's own HLS relay, the same address its Lampa
    // client plays, and goes after them: without it a card whose voices exist only there looked as if the catalogue had nothing.
    function uafilmsVariants(data) {
        var seen = {};
        return (data && Array.isArray(data.sources) ? data.sources : []).map(function (s) {
            if (!s || !s.provider || typeof s.provider.id !== 'string' || !/^[a-z0-9_-]{2,30}$/.test(s.provider.id) ||
                typeof s.url !== 'string' || s.url.length > 2000 || s.streamable === false) return null;
            var provider = s.provider.id, params = {}, page = '', relay = '';
            var direct = /^(ashdi|zetvideo|moonanime)$/.test(provider);
            try {
                var url = new URL(s.url);
                if (url.origin !== UAFILMS || url.username || url.password || url.pathname !== '/master.m3u8') return null;
                url.search.slice(1).split('&').forEach(function (pair) {
                    var at = pair.indexOf('=');
                    if (at > 0) params[pair.slice(0, at)] = decodeURIComponent(pair.slice(at + 1));
                });
            } catch (e) { return null; }
            if (params.cdn && params.cdn !== provider) return null;
            if (provider === 'ashdi' && /^\d{1,10}$/.test(params.id || '')) page = 'https://ashdi.vip/vod/' + params.id;
            else if (provider === 'zetvideo' && /^\d{1,10}$/.test(params.id || '')) page = 'https://zetvideo.net/vod/' + params.id;
            else if (provider === 'moonanime' && moonPage(params.url || '')) page = params.url;
            else if (!direct && (!s.type || s.type === 'hls')) relay = s.url;
            if (!page && !relay) return null;
            var name = typeof s.provider.name === 'string' ? s.provider.name.replace(/\s+/g, ' ').trim().slice(0, 30) : '';
            var player = provider === 'zetvideo' ? 'UAflix' : provider === 'moonanime' ? 'Moon' : provider === 'ashdi' ? 'Ashdi' : name || provider;
            var track = Array.isArray(s.audioTracks) && s.audioTracks.length === 1 ? s.audioTracks[0] : '';
            var trackStudio = Array.isArray(s.audioTrackStudios) && s.audioTrackStudios.length === 1 && s.audioTrackStudios[0];
            var studio = [s.studio && s.studio.name, trackStudio && trackStudio.name, track].filter(function (name) {
                return typeof name === 'string' && name.trim();
            })[0] || '';
            studio = studio.replace(/\s+/g, ' ').trim();
            var generic = !studio || studio === 'Ashdi' || studio === 'ZetVideo' || studio === 'Плеєр' || studio.toLowerCase() === player.toLowerCase();
            if (generic) studio = s.lang === 'en' ? 'Субтитри' : 'Озвучення';
            var label = generic && player === 'UAflix' ? 'UAflix' : studio + ' · ' + player, key = provider + '|' + studio;
            if (seen[key]) return null;
            seen[key] = true;
            // `relay` is the catalogue's own playlist for this player: the way back when reading the hosting directly fails.
            return {key: key, label: label, player: player, page: page, stream: relay, relay: s.url, voice: generic ? '' : studio, shared: s.sharedVideo === true, subs: studio === 'Субтитри'};
        }).filter(Boolean).sort(function (a, b) { return (a.subs - b.subs) || (!!a.stream - !!b.stream); }); // Ukrainian voices first, the subtitled original after them; relayed players after the direct ones
    }
    // The address the catalogue's own client plays: the season and episode added to a series, cors=1 for Ashdi and Tortuga (Lampa's own player),
    // and for one video shared by several voices the voice to merge in.
    function uafilmsPlayUrl(variant, season, episode) {
        var url = String(variant.relay || '');
        function add(part) { url += (url.indexOf('?') < 0 ? '?' : '&') + part; }
        if (season && !/[?&]s=/.test(url)) add('s=' + season);
        if (season && !/[?&]e=/.test(url)) add('e=' + episode);
        if (variant.shared && variant.voice && !/[?&]voice=/.test(url)) add('voice=' + encodeURIComponent(variant.voice) + '&mergeAudio=1');
        if ((/^(ashdi|tortuga)\|/.test(variant.key) || /ashdi|tortuga/i.test(url)) && !/[?&]cors=/.test(url)) add('cors=1');
        return url;
    }
    // The catalogue's own search (TMDB-shaped records) is the way to find a card whose TMDB number has no players: the same show can sit under another
    // number, and its name there is often different. Candidates are judged by everything the record carries, not by the name alone: the names (all of
    // the card's), the year, movie or series, the original language and the genres. `plain` skips the threshold (a name typed by hand).
    function uafilmsSimilar(movie, results, extra, plain) {
        var names = fullNames(movie, extra), cards = names.map(nameWords).filter(function (c) { return c.length; });
        // The same original title is the surest name trait, in any script (Japanese, Korean): compared with spaces and punctuation removed.
        var squash = function (value) { return String(value || '').toLowerCase().replace(/[\s\u3000\u30fb!\uff01?\uff1f~\uff5e\-:\uff1a,\uff0c.\u3002'"\u2019()\uff08\uff09]+/g, ''); };
        var flat = names.map(normalize).filter(Boolean), squashed = names.map(squash).filter(Boolean);
        var tv = !!(movie.media_type === 'tv' || movie.name || movie.number_of_seasons || movie.first_air_date);
        var year = parseInt(String(movie.release_date || movie.first_air_date || '').slice(0, 4), 10) || 0;
        var genres = (movie.genres || []).map(function (g) { return g && typeof g === 'object' ? g.id : g; }).concat(movie.genre_ids || []).map(Number).filter(Boolean);
        var language = String(movie.original_language || '').toLowerCase(), own = String(movie.id || '');
        var seen = {};
        return (Array.isArray(results) ? results : []).map(function (r) {
            if (!r || !/^\d{1,10}$/.test(String(r.id)) || seen[r.id] || (!plain && String(r.id) === own)) return null;
            seen[r.id] = true;
            var resultTv = r.media_type ? r.media_type === 'tv' : !!(r.name && !r.title);
            if (r.media_type && r.media_type !== 'tv' && r.media_type !== 'movie') return null;
            var theirs = [r.title, r.name, r.original_title, r.original_name].filter(function (n) { return typeof n === 'string' && n; });
            var nameScore = Math.min(12, titleScore(theirs, cards));
            if (theirs.some(function (n) { return (normalize(n) && flat.indexOf(normalize(n)) >= 0) || (squash(n) && squashed.indexOf(squash(n)) >= 0); })) nameScore = 12;
            var score = nameScore / 12 * 60, why = [];
            if (nameScore) why.push('назва');
            var ry = parseInt(String(r.release_date || r.first_air_date || '').slice(0, 4), 10) || 0;
            if (year && ry) {
                var gap = Math.abs(year - ry);
                if (gap === 0) { score += 25; why.push('рік'); } else if (gap === 1) { score += 15; why.push('рік ±1'); } else if (gap > 3) score -= 25;
            }
            if (resultTv === tv) { score += 10; why.push(tv ? 'серіал' : 'фільм'); } else score -= 60;
            if (language && String(r.original_language || '').toLowerCase() === language) { score += 5; why.push('мова'); }
            var ids = (r.genre_ids || []).map(Number), common = genres.filter(function (g) { return ids.indexOf(g) >= 0; }).length;
            var union = genres.length + ids.length - common;
            if (union && common) { score += 10 * common / union; why.push('жанр'); }
            // The same description is the one trait that does not depend on how the show is named; without it (or a name) the traits above are shared by
            // half of the catalogue, so they never make a candidate on their own.
            var shared = 0, mine = nameWords(movie.overview), their = nameWords(r.overview);
            if (mine.length >= 6 && their.length >= 6) shared = mine.filter(function (w) { return their.some(function (o) { return sameWord(o, w); }); }).length / Math.min(mine.length, their.length);
            if (shared >= 0.25) why.push('опис');
            score += Math.min(20, shared * 40);
            var title = String(r.title || r.name || r.original_title || r.original_name || '').replace(/\s+/g, ' ').trim();
            return {id: String(r.id), title: shortName(title), year: ry ? String(ry) : '', score: Math.round(score), why: why, original: String(r.original_title || r.original_name || ''), tv: resultTv, anchored: !!nameScore || shared >= 0.25};
        }).filter(function (c) { return c && (plain || (c.anchored && c.score >= 45)); }).sort(function (a, b) { return b.score - a.score; }).slice(0, plain ? 8 : 5);
    }

    var SOURCE_NAMES = {anitube: 'AniTube', uafilms: 'UAFilms', animeon: 'AnimeOn', uafix: 'UAflix', uaserials: 'UA Serials', eneyida: 'Eneyida', klon: 'Klon UA', bamboo: 'BambooUA', kodik: 'Kodik', dorama: 'DoramaUA', anilibria: 'AniLibria (рос.)'};
    var MULTI_SEASON_SOURCES = {uafix: true, uafilms: true, uaserials: true, eneyida: true, klon: true, bamboo: true, kodik: true, dorama: true};
    function isMultiSeason(name) { return !!MULTI_SEASON_SOURCES[name]; }
    // Prefer catalogues that fit the Lampa card. These lists contain only sources already supported by this plugin;
    // hidden and Russian-only sources are filtered by sourceAllowed() before a search starts.
    var CONTENT_SOURCE_ORDER = {
        anime: ['anitube', 'animeon', 'uafilms', 'uafix', 'uaserials', 'klon', 'eneyida', 'anilibria', 'kodik'],
        movie: ['klon', 'uafix', 'uafilms', 'uaserials', 'eneyida', 'bamboo'],
        series: ['uaserials', 'uafilms', 'uafix', 'klon', 'eneyida', 'kodik'],
        dorama: ['bamboo', 'dorama', 'uaserials', 'uafilms', 'uafix', 'klon', 'eneyida', 'kodik']
    };
    function cardContentType(movie) {
        movie = movie || {};
        var genres = (movie.genres || []).map(function (genre) { return genre && typeof genre === 'object' ? genre.id : genre; }).concat(movie.genre_ids || []).map(Number);
        var isAnimation = genres.indexOf(16) >= 0;
        var language = String(movie.original_language || '').toLowerCase();
        var countries = [].concat(movie.origin_country || []).concat((movie.production_countries || []).map(function (country) { return country && country.iso_3166_1; }))
            .map(function (country) { return String(country || '').toUpperCase(); });
        var eastAsian = /^(ja|zh|cn|ko)$/.test(language) || countries.some(function (country) { return /^(JP|CN|KR|TW|HK)$/.test(country); });
        var tv = !!(movie.media_type === 'tv' || movie.name || movie.number_of_seasons || movie.first_air_date);
        // Animation alone is not enough: this avoids treating ordinary Western cartoons as anime.
        if (isAnimation && (eastAsian || (!language && !countries.length))) return 'anime';
        if (tv && eastAsian) return 'dorama';
        return tv ? 'series' : 'movie';
    }
    var SOURCE_ORDER_KEY = 'anitube_source_order';
    var CONTENT_TYPE_NAMES = {movie: 'Фільми', series: 'Серіали', anime: 'Аніме', dorama: 'Дорами'};
    function savedSourceOrders() {
        var orders = Lampa.Storage.get(SOURCE_ORDER_KEY, {});
        if (typeof orders === 'string') {
            try { orders = JSON.parse(orders); } catch (e) { return {}; }
        }
        return orders && typeof orders === 'object' && !Array.isArray(orders) ? orders : {};
    }
    function categorySourceOrder(type) {
        var defaults = CONTENT_SOURCE_ORDER[type];
        var stored = savedSourceOrders()[type], order = [];
        (Array.isArray(stored) ? stored.concat(defaults) : defaults).forEach(function (name) {
            if (defaults.indexOf(name) >= 0 && order.indexOf(name) < 0) order.push(name);
        });
        return order;
    }
    function sourceOrderFor(movie) {
        return categorySourceOrder(cardContentType(movie)).filter(sourceAllowed);
    }
    // Read the site's public API directly on Android, through the owner's Worker on TVs.
    function animeonApi(action, params, success, failure, scope) {
        var paths = {search: '/anime?search=' + encodeURIComponent(params.q || ''),
            translations: '/player/' + params.id + '/translations',
            episodes: '/player/' + params.id + '/episodes?take=100&skip=' + (params.skip || 0) + '&playerId=' + params.player + '&translationId=' + params.translation};
        function read(value) {
            try { value = typeof value === 'string' ? JSON.parse(value) : value; } catch (e) { return failure(null, 'invalid_json'); }
            success(value);
        }
        direct('https://animeon.club/api' + paths[action], {dataType: 'text', headers: {'Referer': '', 'Accept': 'application/json'}}, read, function () {
            var query = Object.keys(params).map(function (key) { return key + '=' + encodeURIComponent(params[key]); }).join('&');
            ajaxRetry({url: homeProxy() + '/animeon/' + action + '?' + query + '&key=' + encodeURIComponent(homeKey()), dataType: 'text', timeout: 20000, success: read,
                error: function (xhr) { failure(xhr, xhr && xhr.status === 404 ? 'онови Worker у Cloudflare для прямого AnimeOn' : 'AnimeOn не відповів'); }}, scope);
        }, scope);
    }
    function animeonCatalog(data) {
        return ((data && (data.results || data.result)) || []).filter(function (item) { return item && /^\d{1,10}$/.test(String(item.id)); }).map(function (item) {
            var title = String(item.titleUa || item.title || '').trim();
            return {title: title, names: [title, item.titleEn], url: 'animeon:' + item.id + ':1', year: String(item.year || (item.releaseDate || '').slice(0, 4)),
                note: item.titleEn || '', ref: {id: item.id, season: 1}};
        }).filter(function (item) { return !!item.title; });
    }
    function animeonLoadVoices(id, success, failure, scope) {
        animeonApi('translations', {id: id}, function (data) {
            var jobs = [];
            (data.translations || []).forEach(function (item) {
                if (!item.translation) return;
                (item.player || []).filter(function (player) { return /ashdi/i.test(player.name); }).forEach(function (player) {
                    jobs.push({label: String(item.translation.name || 'Українська озвучка').replace(/\s*\|\s*/g, ' · ').trim(), player: 'Ashdi', episodes: [], translation: item.translation.id, playerId: player.id});
                });
            });
            if (!jobs.length) return success([]);
            var pending = jobs.length, failed = false;
            function fail(xhr, why) { if (!failed) { failed = true; failure(xhr, why); } }
            jobs.forEach(function (job) {
                function page(skip) {
                    animeonApi('episodes', {id: id, player: job.playerId, translation: job.translation, skip: skip}, function (data) {
                        if (failed) return;
                        var episodes = data.episodes || [], before = job.episodes.length;
                        episodes.forEach(function (episode) {
                            if (!/^\d{1,10}$/.test(String(episode.id)) || !Number.isFinite(Number(episode.episode))) return;
                            if (job.episodes.some(function (entry) { return entry.ref.episode_id === episode.id; })) return;
                            job.episodes.push({title: Number(episode.episode) === 0 ? 'Спецвипуск 0' : 'Серія ' + episode.episode,
                                url: 'animeon:' + episode.id, ref: {episode_id: episode.id}, subtitles: true});
                        });
                        if (data.pagination && data.pagination.hasMore && episodes.length) {
                            if (before === job.episodes.length) return fail(null, 'AnimeOn повторив сторінку серій');
                            if (skip >= 20000) return fail(null, 'завеликий список серій');
                            return page(skip + episodes.length);
                        }
                        if (--pending === 0) success(jobs.filter(function (voice) { return voice.episodes.length; }));
                    }, fail, scope);
                }
                page(0);
            });
        }, failure, scope);
    }
    // AnimeOn's own API names the episode's Ashdi page. It has no CORS, so a TV asks through the owner's Worker.
    function animeonPlayerPage(id, success, failure) {
        function read(text) {
            var page = '';
            try {
                var address = new URL(JSON.parse(text).videoUrl);
                page = address.origin + address.pathname;
            } catch (e) {}
            if (ashdiPage(page)) success(page);
            else failure('AnimeOn не дав адресу плеєра');
        }
        function proxy() {
            var home = homeProxy();
            if (!home) return failure('домашній проксі не налаштовано');
            ajaxRetry({url: homeUrl(home, 'animeon', 'id', id), dataType: 'text', timeout: 20000, cache: false, success: read, error: function (xhr) {
                failure(xhr && xhr.status === 404 ? 'потрібно оновити Worker у Cloudflare' : 'AnimeOn не відповів');
            }});
        }
        direct('https://animeon.club/api/player/' + id + '/episode', {dataType: 'text'}, read, proxy);
    }
    function animeonStream(ref, wantSubtitles, success, failure) {
        animeonPlayerPage(ref.episode_id, function (page) {
            ashdiStream(page, function (stream, subtitles) { success(stream, wantSubtitles ? subtitles || [] : []); }, failure);
        }, failure);
    }

    // ---- Ashdi catalogue pages (ashdi.vip/serial/<id>, /vod/<id>): every voice with seasons and episodes as plain JSON ------------
    // Read like the player pages. Used by Klon UA (the Makhno source, which found such a page through a third-party aggregator, was removed).
    function ashdiCatalogPage(value) {
        try {
            var page = new URL(value);
            return page.protocol === 'https:' && page.hostname === 'ashdi.vip' && !page.port && /^\/(?:serial|vod)\/\d+$/.test(page.pathname);
        } catch (e) { return false; }
    }
    function ashdiHtml(url, success, failure, scope) {
        function done(html) {
            if (String(html).indexOf('Змініть країну перегляду') !== -1) failure('Ashdi не пускає країну цього сервера');
            else success(String(html));
        }
        direct(url, {dataType: 'text', headers: {'Referer': HOME}}, done, function (e) {
            proxyEmbed(url, done, function (xhr) {
                failure(homeProxy() ? failureText(xhr, reason(e)) : (e === 'не Android' ? 'на цьому пристрої потрібен домашній проксі (Налаштування → ДубльUA)' : e));
            }, scope);
        }, scope);
    }
    function ashdiPlaylist(html) {
        var raw = String(html || '');
        var quoted = raw.match(/\bfile\s*:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*[,}]/);
        if (quoted) {
            try {
                var parsed = JSON.parse(jsString(quoted[1]));
                if (Array.isArray(parsed)) return parsed;
            } catch (e) {}
        }
        var direct = raw.match(/\bfile\s*:\s*(\[[\s\S]*?\])\s*[,}]/);
        if (!direct) return [];
        try {
            var data = JSON.parse(direct[1]);
            return Array.isArray(data) ? data : [];
        } catch (e) { return []; }
    }
    // voices -> seasons -> episodes becomes {seasonNumber: [{label, episodes: [{title, url, subs}]}]}
    function voiceSeasons(data) {
        var seasons = {};
        function episodesOf(items) {
            return (items || []).filter(function (e) { return e && e.file && media(String(e.file)); }).map(function (e) {
                return {title: String(e.title || '').trim(), url: String(e.file), subs: subtitleList(e.subtitle, 'ashdi.vip')};
            });
        }
        function add(number, label, episodes) {
            var voices = seasons[number] = seasons[number] || [];
            if (episodes.length && !voices.some(function (v) { return v.label === label; })) voices.push({label: label, episodes: episodes});
        }
        data.forEach(function (voice) {
            var label = String(voice.title || '').replace(/\s*\|\s*/g, ' · ').replace(/\s+/g, ' ').trim() || 'Ashdi';
            var children = voice.folder || [];
            if (children.length && children[0].file) return add(1, label, episodesOf(children)); // no season level
            children.forEach(function (folder, index) {
                var number = parseInt((String(folder.title || '').match(/\d+/) || [])[0], 10) || index + 1;
                add(number, label, episodesOf(folder.folder));
            });
        });
        Object.keys(seasons).forEach(function (number) { if (!seasons[number].length) delete seasons[number]; });
        return seasons;
    }
    // DoramaUA's public API and the plain JSON/HTML configuration of its player. No provider JavaScript is run.
    var DORAMA_API = 'https://api.doramaua.tv/api/v2';
    var DORAMA_PLAYER = 'https://w.davidog.top';
    function doramaApi(path, success, failure, scope) {
        ajaxRetry({url: DORAMA_API + path, dataType: 'json', timeout: 20000, cache: false, success: success, error: failure}, scope);
    }
    function doramaCatalog(data) {
        var seen = {};
        return (data && Array.isArray(data.serials) ? data.serials : []).map(function (entry) {
            if (!entry || !/^[a-z0-9-]{1,120}$/i.test(String(entry.slug || '')) || seen[entry.slug]) return null;
            var title = String(entry.name || '').replace(/\s+/g, ' ').trim();
            if (!title) return null;
            seen[entry.slug] = true;
            var year = String(entry.start_year || '');
            var count = entry.last_episode && entry.episodes_all ? entry.last_episode + ' з ' + entry.episodes_all + ' сер.' : '';
            return {title: title, names: [title, entry.original_name, entry.alternative_name], url: 'dorama:' + entry.slug,
                note: [year, entry.countries, count].filter(Boolean).join(' · '), year: year, ref: {slug: entry.slug}};
        }).filter(Boolean);
    }
    function doramaPlayerUrl(ref) {
        if (!ref || !/^[1-9]\d{0,7}$/.test(String(ref.id)) || !/^[1-9]\d{0,3}$/.test(String(ref.ep)) ||
            (ref.track != null && !/^[1-9]\d{0,5}$/.test(String(ref.track)))) return '';
        var url = DORAMA_PLAYER + '/' + ref.id + '?ep=' + ref.ep + (ref.track ? '&track=' + ref.track : '');
        if (ref.seasonParam) {
            if (!/^(season|s)$/.test(ref.seasonParam) || !/^[1-9]\d{0,3}$/.test(String(ref.season))) return '';
            url += '&' + ref.seasonParam + '=' + ref.season;
        }
        return url;
    }
    function doramaPlayerPage(ref, success, failure, scope) {
        if (scope && scope.closed) return;
        var url = doramaPlayerUrl(ref);
        if (!url) return failure('некоректна адреса серії');
        function done(html) {
            if (scope && scope.closed) return;
            html = String(html);
            if (!/data-config\s*=/.test(html) && /не[\s\S]{0,15}доступно в вашем регионе|Змініть країну перегляду/i.test(html)) return failure('DoramaUA не пускає країну цього з’єднання');
            if (browserChallenge(html)) return failure('DoramaUA вимагає перевірку браузера');
            success(html);
        }
        function whyFailed(xhr) {
            var said = '';
            try { said = repairText(JSON.parse(xhr.responseText).error) || ''; } catch (e) {}
            return xhr && xhr.status === 404 ? 'онови Worker у Cloudflare для DoramaUA' : said || reason(xhr);
        }
        function failed(xhr) { if (!scope || !scope.closed) failure(whyFailed(xhr)); }
        // Select the network path before the request; a region/access refusal is never retried through another server.
        if (Lampa.Platform && Lampa.Platform.is('android') && Lampa.Reguest) {
            try { return trackRequest(scope, new Lampa.Reguest()['native'](url, done, failed, null, {dataType: 'text', timeout: 20000,
                headers: {'User-Agent': 'AniTubeLampa/' + VERSION, 'Accept-Language': 'uk-UA,uk;q=0.9,en;q=0.8'}})); }
            catch (e) { return failed(e); }
        }
        var params = {id: ref.id, ep: ref.ep, track: ref.track, season: ref.season, seasonParam: ref.seasonParam};
        var query = Object.keys(params).filter(function (key) { return params[key] != null && params[key] !== ''; })
            .map(function (key) { return key + '=' + encodeURIComponent(params[key]); }).join('&');
        function viaWorker(note) {
            ajaxRetry({url: homeProxy() + '/dorama/player?' + query + '&key=' + encodeURIComponent(homeKey()),
                dataType: 'text', timeout: 25000, cache: false, success: done, error: function (xhr) {
                    // The box was tried first and said nothing: its reason travels with the Worker's failure.
                    failure(note ? note + '; запасний шлях через Worker теж не вдався: ' + whyFailed(xhr) : whyFailed(xhr));
                }}, scope);
        }
        if (!boxAddress()) return viaWorker();
        boxRequest('dorama/player', params, 'text', done, function (xhr) {
            // The box answered with a reason (a refusal, an error status): that is shown as it is. Only silence (switched off, moved to another
            // address, a stale one saved in another Lampa) sends the request to the Worker instead.
            if (xhr && xhr.status) return failure(boxReason(xhr));
            viaWorker(boxReason(xhr));
        });
    }
    function doramaInput(doc, id) {
        var input = doc.querySelector('#inputData');
        return input && input.getAttribute('data-playlist') === String(id) ? input : null;
    }
    // The name is only a first guess. A subtitle track is then checked against the files its player really has (doramaVerify):
    // "probe" means it is checked, "tentative" means it is shown only if the check finds a Ukrainian file.
    function doramaVoice(name) {
        var ua = /\(UA\)/i.test(name) || /(?:^|[^A-Za-z])UA(?:[^A-Za-z]|$)/.test(name) || /укра[їи]н/i.test(name), subs = /субтитр|сабы|субтитри/i.test(name), auto = /авто/i.test(name);
        if (/^Превью|^Оригинал/i.test(name) || /\((?:KG|EN|KR|JP|CN|PL|IL)\)/i.test(name)) return null;
        if (ua) return {label: auto ? 'Автосубтитри (укр.)' : subs ? 'Субтитри (укр.)' : name, kind: auto ? 2 : subs ? 1 : 0, probe: subs || auto};
        if (subs && !auto && !russianEnabled()) return {label: 'Субтитри', kind: 1, probe: true, tentative: true};
        if (!russianEnabled() || auto) return null;
        return {label: subs ? 'Субтитри (рос.)' : name + ' (рос.)', kind: 3, probe: subs};
    }
    function doramaSeasons(html, id, keepTentative) {
        var input = doramaInput(page(html), id), playlist, seasons = {};
        if (!input) return seasons;
        try { playlist = JSON.parse(input.textContent); } catch (e) { return seasons; }
        if (!playlist || typeof playlist !== 'object' || Array.isArray(playlist)) return seasons;
        var seasonParam = input.getAttribute('data-season-name');
        seasonParam = /^(season|s)$/.test(seasonParam) ? seasonParam : '';
        Object.keys(playlist).filter(function (s) { return /^[1-9]\d{0,3}$/.test(s); }).forEach(function (s) {
            // A player without a season selector must not silently play season 1 for another season.
            if (!seasonParam && String(input.getAttribute('data-season')) !== s) return;
            var byVoice = {}, order = [], episodes = playlist[s];
            if (!episodes || typeof episodes !== 'object' || Array.isArray(episodes)) return;
            Object.keys(episodes).filter(function (ep) { return /^[1-9]\d{0,3}$/.test(ep); }).sort(function (a, b) { return +a - +b; }).forEach(function (ep) {
                if (!Array.isArray(episodes[ep])) return;
                episodes[ep].forEach(function (entry) {
                    if (!entry || !/^[1-9]\d{0,5}$/.test(String(entry.voice_id)) ||
                        (entry.season != null && String(entry.season) !== s) || (entry.episode != null && String(entry.episode) !== ep)) return;
                    var name = String(entry.voice_name || '').replace(/\s+/g, ' ').trim(), info = name && doramaVoice(name);
                    if (!info || (info.tentative && !keepTentative)) return;
                    var voice = byVoice[entry.voice_id];
                    if (!voice) { voice = byVoice[entry.voice_id] = {label: info.label, kind: info.kind, episodes: [], track: String(entry.voice_id), probe: !!info.probe, tentative: !!info.tentative}; order.push(voice); }
                    if (voice.episodes.some(function (e) { return e.ref.ep === +ep; })) return;
                    voice.episodes.push({title: 'Серія ' + ep, url: 'dorama:' + id + ':' + s + ':' + ep + ':' + entry.voice_id,
                        ref: {id: id, season: +s, seasonParam: seasonParam, ep: +ep, track: String(entry.voice_id)}});
                });
            });
            order.sort(function (a, b) { return a.kind - b.kind; });
            if (order.length) seasons[s] = order;
        });
        return seasons;
    }
    function doramaMedia(raw, subtitle) {
        try {
            var u = new URL(raw, DORAMA_PLAYER);
            if (u.protocol !== 'https:' || u.username || u.password || u.port) return '';
            var host = subtitle ? /^(?:w|s\d+)\.davidog\.top$/i : /^s\d+\.davidog\.top$/i;
            return host.test(u.hostname) && (subtitle ? /\.(vtt|srt)$/i : /\.m3u8$/i).test(u.pathname) ? u.href : '';
        } catch (e) { return ''; }
    }
    function doramaStream(ref, success, failure) {
        doramaPlayerPage(ref, function (html) {
            var doc = page(html), input = doramaInput(doc, ref.id), config = doc.querySelector('[data-config]'), stream = '';
            if (!input || input.getAttribute('data-episode') !== String(ref.ep) ||
                String(input.getAttribute('data-voice') || '').split('#')[0] !== String(ref.track) || input.getAttribute('data-season') !== String(ref.season)) {
                return failure('DoramaUA повернув іншу серію або озвучення; обери інший доступний варіант');
            }
            try { stream = doramaMedia(JSON.parse(config.getAttribute('data-config')).hls); } catch (e) {}
            if (!stream) return failure('DoramaUA: на сторінці немає підтримуваного відео');
            var subtitles = [];
            [['ua', 'Українські'], ['ru', 'Російські']].forEach(function (pair) {
                var url = doramaMedia(config.getAttribute('data-' + pair[0] + '_subtitle') || '', true);
                if (url && (pair[0] === 'ua' || russianEnabled())) subtitles.push({label: pair[1], url: url});
            });
            success(stream, subtitles);
        }, failure);
    }

    // Which subtitle files a DoramaUA player page really offers (the page lists them as data-ua_subtitle / data-ru_subtitle / data-en_subtitle).
    function doramaSubtitleFiles(html) {
        var node = page(html).querySelector('[data-config]'), found = {ua: false, ru: false, en: false};
        if (!node) return found;
        ['ua', 'ru', 'en'].forEach(function (lang) { found[lang] = !!doramaMedia(node.getAttribute('data-' + lang + '_subtitle') || '', true); });
        return found;
    }
    var doramaSubtitleCache = {};
    function cacheDoramaSubtitles(cacheKey, value) {
        var keys = Object.keys(doramaSubtitleCache);
        if (keys.length >= 100) delete doramaSubtitleCache[keys[0]];
        return (doramaSubtitleCache[cacheKey] = value);
    }
    // Subtitle tracks are labelled by what their first episode really has, not by their name. A track whose files cannot be read keeps its name's
    // guess (or stays hidden when it was only a guess). Waits at most DORAMA_VERIFY_MS, then shows what it has; late answers are kept for next time.
    var DORAMA_VERIFY_MS = 8000;
    function doramaVerify(seasons, id, done, parent, timeout) {
        var scope = {requests: []};
        var first = {}, tracks = [];
        Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; }).forEach(function (number) {
            seasons[number].forEach(function (voice) {
                if (voice.probe && voice.episodes.length && !first[voice.track]) { first[voice.track] = voice.episodes[0].ref; tracks.push(voice.track); }
            });
        });
        tracks = tracks.slice(0, 4);
        var results = {}, pending = tracks.length, finished = false, timer = null;
        function apply() {
            Object.keys(seasons).forEach(function (number) {
                seasons[number] = seasons[number].filter(function (voice) {
                    if (!voice.probe) return true;
                    var files = results[voice.track];
                    // Files that exist decide: another language without a Ukrainian file means the name was wrong (the track is offered as Russian when
                    // that is wanted). No file at all proves nothing (subtitles may be burned into the video), so the name's guess stays.
                    if (files && (files.ua || files.ru || files.en)) {
                        if (files.ua) {
                            voice.label = voice.kind === 2 ? 'Автосубтитри (укр.)' : 'Субтитри (' + (files.ru && russianEnabled() ? 'укр. + рос.' : 'укр.') + ')';
                            voice.kind = voice.kind === 2 ? 2 : 1;
                        } else if (files.ru && russianEnabled() && voice.kind !== 2) {
                            voice.label = 'Субтитри (рос.)'; voice.kind = 3;
                        } else return false;
                        voice.tentative = false;
                    }
                    return !voice.tentative;
                });
                seasons[number].sort(function (a, b) { return a.kind - b.kind; });
                if (!seasons[number].length) delete seasons[number];
            });
        }
        function stop() { finished = true; clearTimeout(timer); cancelRequests(scope); }
        function finish() { if (finished) return; stop(); apply(); done(); }
        if (!pending) return finish();
        timer = setTimeout(finish, timeout == null ? DORAMA_VERIFY_MS : timeout);
        trackRequest(parent, {abort: stop});
        tracks.forEach(function (track) {
            var cached = doramaSubtitleCache[id + ':' + track];
            if (cached) { results[track] = cached; if (--pending === 0) finish(); return; }
            doramaPlayerPage(first[track], function (html) {
                results[track] = cacheDoramaSubtitles(id + ':' + track, doramaSubtitleFiles(html));
                if (--pending === 0) finish();
            }, function () { results[track] = null; if (--pending === 0) finish(); }, scope);
        });
    }

    // Other names of the card from TMDB (Ukrainian, English; the Russian one is attached as .ru): a card shown with its Japanese name can still be found.
    function tmdbTitles(movie, done, scope) {
        var finished = false;
        function finish(list) { if (!finished) { finished = true; clearTimeout(timer); done(list || []); } }
        var timer = setTimeout(function () { finish([]); }, 4000);
        trackRequest(scope, {abort: function () { finished = true; clearTimeout(timer); }});
        try {
            if (!(movie && movie.id && window.Lampa && Lampa.TMDB && Lampa.TMDB.api && Lampa.Reguest)) return finish([]);
            var kind = (movie.name || movie.number_of_seasons || movie.first_air_date) ? 'tv' : 'movie';
            var request = new Lampa.Reguest();
            request.silent(Lampa.TMDB.api(kind + '/' + movie.id + '/translations?api_key=' + Lampa.TMDB.key()), function (data) {
                var found = {};
                ((data && data.translations) || []).forEach(function (entry) {
                    var name = entry && entry.data && (entry.data.name || entry.data.title);
                    if (name && /^(uk|en|ru)$/.test(entry.iso_639_1)) found[entry.iso_639_1] = String(name);
                });
                var names = [found.uk, found.en].filter(Boolean);
                names.ru = found.ru || '';   // kept apart: Russian sources use it, Ukrainian ones and the follow list do not
                finish(names);
            }, function () { finish([]); });
            if (typeof request.clear === 'function') trackRequest(scope, {abort: function () { request.clear(); }});
        } catch (e) { finish([]); }
    }
    // Names written in Japanese/Chinese/Korean letters rarely match anything, so they are tried last.
    function orderTerms(terms) {
        var cjk = /[぀-ヿ㐀-鿿가-힯]/;
        return terms.filter(function (t) { return !cjk.test(t); }).concat(terms.filter(function (t) { return cjk.test(t); }));
    }

    // ---- Fifth source: AniLibria (anilibria.top): anime with a Russian voice-over, a higher bitrate than Ashdi --------------
    // The site's own public API (open to any origin). Every season is a separate release, so releases are listed like AniTube's pages.
    var ANILIBRIA_API = 'https://anilibria.top/api/v1';
    function anilibriaCall(path, success, failure, scope) {
        ajaxScoped({url: ANILIBRIA_API + path, dataType: 'json', timeout: 25000, cache: false, success: success, error: failure}, scope);
    }
    // AniLibria's search is fuzzy: it returns releases that merely share a letter or a short word with the query, and it
    // names anime by their romaji ("Sousou no Frieren"). So several words of the card's names are searched and every release
    // is kept only when its own names really share a distinctive word with the card's.
    var WORD_STOP = {the: 1, and: 1, of: 1, season: 1, movie: 1, story: 1, part: 1, special: 1, film: 1, that: 1, with: 1, from: 1, into: 1, your: 1};
    function nameWords(value) {
        var folded = String(value || '').toLowerCase().replace(/[іїє]/g, function (c) { return c === 'і' || c === 'ї' ? 'и' : 'е'; }).replace(/ґ/g, 'г').replace(/ё/g, 'е').replace(/ы/g, 'и');
        // each word once, and no bare numbers (a year like "(2011)" in a title must not count as a shared word)
        return unique(folded.split(/[^a-zа-я0-9]+/).filter(function (w) { return w.length >= 4 && !WORD_STOP[w] && !/^\d+$/.test(w); }));
    }
    function sameWord(a, b) {
        if (a === b) return true;
        // the same word with a different ending ("титанів" ~ "титанов"), not a longer word that merely starts the same way
        return a.length >= 5 && b.length >= 5 && Math.abs(a.length - b.length) <= 2 && a.slice(0, 5) === b.slice(0, 5);
    }
    // A candidate (its list of names) is compared name by name with each of the card's names (`cards` is a list of word lists). They must
    // share at least half of the words on BOTH sides, and either two words or one very long word; a card with a one-word name also
    // accepts a short candidate that has the word ("Naruto" ~ "Naruto: Shippuuden"). One word of a long title ("knight", "tsuihou") is a
    // coincidence, not a match. Returns 0 for "not this one"; a full match of two words scores 12.
    function titleScore(values, cards) {
        var best = 0;
        values.forEach(function (value) {
            var own = nameWords(value);
            if (!own.length) return;
            cards.forEach(function (card) {
                var shared = card.filter(function (w) { return own.some(function (o) { return sameWord(o, w); }); });
                if (!shared.length) return;
                var cardCoverage = shared.length / card.length, ownCoverage = shared.length / own.length;
                var ok = (cardCoverage >= 0.5 && ownCoverage >= 0.5 && (shared.length >= 2 || shared[0].length >= 8)) ||
                    (card.length === 1 && shared[0].length >= 5 && own.length <= 4) ||
                    // A one-word name that is the whole name on both sides ("Дюна" = "Дюна"): four letters are enough.
                    (card.length === 1 && own.length === 1 && shared[0].length >= 4);
                if (ok) best = Math.max(best, Math.min(cardCoverage, ownCoverage) * 10 + shared.length);
                // One name entirely inside the other (the card's "Вигнаний важкоозброєний лицар" in a longer title with a subtitle) is a strong match too.
                if ((shared.length === card.length && card.length >= 2) || (shared.length === own.length && own.length >= 2)) best = Math.max(best, 9 + shared.length);
            });
        });
        return best;
    }
    function anilibriaScore(release, cards) {
        var name = release.name || {};
        return titleScore([name.main, name.english, name.alternative], cards);
    }
    // "2 сезон", "Season 2", "2nd Season", "[ТВ-2]", "... II", "... 2" at the end of a name -> 2; 0 when the name says nothing about a season.
    function seasonNumberIn(value) {
        var text = String(value || ''), m;
        if ((m = text.match(/(\d+)\s*-?(?:й|ий|ій|я|а)?\s*(?:сезон|season)|(?:сезон|season)\s*№?\s*(\d+)/i))) return parseInt(m[1] || m[2], 10);
        if ((m = text.match(/(\d+)(?:st|nd|rd|th)\s+season/i))) return parseInt(m[1], 10);
        if ((m = text.match(/(?:^|[\s\[(])(?:тв|tv)[\s-]*(\d{1,2})(?=$|[\s\]),])/i))) return parseInt(m[1], 10);
        if ((m = text.match(/\s(II|III|IV|V|VI)\s*$/))) return {II: 2, III: 3, IV: 4, V: 5, VI: 6}[m[1]];
        if ((m = text.match(/\s(\d{1,2})\s*$/)) && parseInt(m[1], 10) < 13) return parseInt(m[1], 10);
        return 0;
    }
    // Words of a title without its season marker ("... 2", "2 сезон", "[ТВ-2]", "... II"): releases that share them belong to one show.
    function baseWords(result) {
        var text = String(result.title || '').replace(/(\d+)\s*-?(?:й|ий|ій|я|а)?\s*(?:сезон|season)|(?:сезон|season)\s*№?\s*\d+|\[?\s*(?:тв|tv)[\s-]*\d{1,2}\s*\]?|\s(?:II|III|IV|V|VI)\s*$|\s\d{1,2}\s*$/gi, ' ');
        return nameWords(text);
    }
    function sameFranchise(a, b) {
        var x = baseWords(a), y = baseWords(b);
        if (!x.length || !y.length) return false;
        var shared = x.filter(function (w) { return y.some(function (o) { return sameWord(o, w); }); });
        // most of the words of BOTH titles are shared, so a long title that merely contains the other's words is not the same show
        return shared.length >= 1 && shared.length / Math.max(x.length, y.length) >= 0.6;
    }
    function anilibriaCatalog(data) {
        return (Array.isArray(data) ? data : []).map(function (release) {
            var name = (release && release.name) || {};
            var title = String(name.main || name.english || '').replace(/\s+/g, ' ').trim();
            if (!release || !/^\d{1,8}$/.test(String(release.id)) || !title) return null;
            var year = release.year ? String(release.year) : '';
            return {title: title, names: [name.main, name.english, name.alternative], url: 'anilibria:' + release.id, note: [year, name.english].filter(Boolean).join(' · '), year: year, ref: {id: release.id}};
        }).filter(Boolean);
    }
    // Only HLS addresses on the site's own video hosts are taken; 1080p when the release has it.
    function anilibriaMedia(url) {
        try { return !!url && media(String(url)) && /(^|\.)(libria\.fun|anilibria\.(top|tv)|aniliberty\.top)$/.test(new URL(String(url)).hostname); }
        catch (x) { return false; }
    }
    function anilibriaVoices(data) {
        var episodes = ((data && data.episodes) || []).map(function (e) {
            if (!e) return null;
            var qualities = {}, best = '', height = 0;
            [[1080, e.hls_1080], [720, e.hls_720], [480, e.hls_480]].forEach(function (pair) {
                if (anilibriaMedia(pair[1])) {
                    qualities[pair[0] + 'p'] = String(pair[1]);
                    if (!best) { best = String(pair[1]); height = pair[0]; }
                }
            });
            if (!best) return null;
            var ep = {title: 'Серія ' + e.ordinal, url: best, quality: height};
            if (Object.keys(qualities).length > 1) ep.streamInfo = {height: height, bandwidth: 0, qualities: qualities};
            return ep;
        }).filter(Boolean);
        return episodes.length ? [{label: 'Російська озвучка', episodes: episodes}] : [];
    }

    // A green round play icon drawn as SVG: the earlier green-circle emoji shows as an empty box on TVs whose font has no emoji.
    var ICON = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="10" fill="#2ecc71"></circle><path d="M9.6 7.6v8.8l7.2-4.4z" fill="#ffffff"></path></svg>';
    var CHEVRON = '<svg class="atp-icon" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2"></path></svg>';
    var CHECK = '<svg class="atp-icon" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><path d="m2 8 4 4 8-8" fill="none" stroke="currentColor" stroke-width="2"></path></svg>';
    // Sources with a Russian voice-over are hidden until Settings -> AniTube -> "Показувати російські джерела" is switched on.
    var RUSSIAN_SOURCES = {kodik: true, anilibria: true};
    function russianEnabled() {
        try {
            var value = Lampa.Storage.field('anitube_russian');
            return value === true || value === 'true';
        } catch (e) { return false; }
    }
    function sourceVisible(name) {
        var hidden = Lampa.Storage.get('anitube_hidden_sources', []);
        return !Array.isArray(hidden) || hidden.indexOf(name) < 0;
    }
    function sourceAllowed(name) {
        return sourceVisible(name) && (!RUSSIAN_SOURCES[name] || russianEnabled());
    }
    function autoSourceSwitchEnabled() {
        try {
            var value = Lampa.Storage.field('anitube_auto_source');
            if (value == null || value === '') return true;
            return value === true || value === 'true' || value === 1 || value === '1';
        } catch (e) { return true; }
    }
    var BEST_QUALITY_BUDGET = 3000;
    function bestQualitySourceEnabled() {
        try {
            var value = Lampa.Storage.field('anitube_best_quality_source');
            if (value == null || value === '') return true;
            return value === true || value === 'true' || value === 1 || value === '1';
        } catch (e) { return true; }
    }
    function qualityVoiceMode() {
        try {
            var value = String(Lampa.Storage.field('anitube_quality_voice_mode') || '').trim();
            if (value === 'quality_first' || value === 'dub_first' || value === 'anime_quality') return value;
        } catch (e) {}
        return 'anime_quality';
    }
    function isSubtitleLabel(label) {
        return /субтитр|сабы/i.test(String(label || ''));
    }
    function isRussianLabel(label) {
        return /\(рос\.?\)|російськ/i.test(String(label || ''));
    }
    function preferDubOverSubs(movie, savedVoice) {
        if (savedVoice && isSubtitleLabel(savedVoice)) return false;
        var mode = qualityVoiceMode();
        if (mode === 'quality_first') return false;
        if (mode === 'dub_first') return true;
        return cardContentType(movie) !== 'anime';
    }
    function compareQualityCandidates(a, b, opts) {
        opts = opts || {};
        var ruDiff = (a.isRussian ? 1 : 0) - (b.isRussian ? 1 : 0);
        if (ruDiff) return ruDiff;
        if (opts.preferDub) {
            var dubDiff = (a.isSubs ? 1 : 0) - (b.isSubs ? 1 : 0);
            if (dubDiff) return dubDiff;
        }
        if (opts.isTv) {
            var epDiff = (b.maxEpisode || 0) - (a.maxEpisode || 0);
            if (epDiff) return epDiff;
            var targetDiff = (b.hasTarget ? 1 : 0) - (a.hasTarget ? 1 : 0);
            if (targetDiff) return targetDiff;
        }
        var heightDiff = (b.height || 0) - (a.height || 0);
        if (heightDiff) return heightDiff;
        var bwDiff = (b.bandwidth || 0) - (a.bandwidth || 0);
        if (bwDiff) return bwDiff;
        if (a.source === b.source) {
            var savedDiff = (b.savedVoiceMatch ? 1 : 0) - (a.savedVoiceMatch ? 1 : 0);
            if (savedDiff) return savedDiff;
            var localDubDiff = (a.isSubs ? 1 : 0) - (b.isSubs ? 1 : 0);
            if (localDubDiff) return localDubDiff;
            return (a.voiceIndex || 0) - (b.voiceIndex || 0);
        }
        return (a.orderIndex || 0) - (b.orderIndex || 0);
    }
    function sourceSettings() {
        var back = Lampa.Controller.enabled().name;
        function change(picked, row) {
            var hidden = Lampa.Storage.get('anitube_hidden_sources', []);
            hidden = Array.isArray(hidden) ? hidden.slice() : [];
            var index = hidden.indexOf(picked.value);
            if (index < 0) hidden.push(picked.value); else hidden.splice(index, 1);
            Lampa.Storage.set('anitube_hidden_sources', hidden);
            picked.checked = index >= 0;
            picked.subtitle = picked.checked ? 'Показувати' : 'Приховано';
            if (row) row.find('.selectbox-item__subtitle').text(picked.subtitle);
        }
        Lampa.Select.show({title: 'Показати / сховати джерела', nohide: true,
            items: Object.keys(SOURCE_NAMES).map(function (name) {
                var visible = sourceVisible(name);
                return {title: SOURCE_NAMES[name], subtitle: visible ? 'Показувати' : 'Приховано', value: name, checkbox: true, checked: visible};
            }),
            onBack: function () { Lampa.Controller.toggle(back); },
            onCheck: change,
            onSelect: change
        });
    }
    function sourcePrioritySettings() {
        var back = Lampa.Controller.enabled().name;
        function confirm(title, accept, cancel) {
            Lampa.Select.show({title: title, items: [{title: 'Скасувати', selected: true}, {title: 'Підтвердити', accept: true}],
                onBack: cancel, onSelect: function (picked) { if (picked.accept) accept(); else cancel(); }});
        }
        function reset(type) {
            var caption = type ? 'для категорії «' + CONTENT_TYPE_NAMES[type] + '»' : 'для всіх категорій';
            var close = type ? function () { showCategory(type); } : showCategories;
            confirm('Відновити стандартний порядок ' + caption + '?', function () {
                var orders = type ? savedSourceOrders() : {};
                if (type) delete orders[type];
                Lampa.Storage.set(SOURCE_ORDER_KEY, orders);
                close();
            }, close);
        }
        function showPositions(type, name) {
            var order = categorySourceOrder(type), from = order.indexOf(name);
            var close = function () { showCategory(type, name); };
            Lampa.Select.show({title: 'Позиція · ' + SOURCE_NAMES[name], items: order.map(function (other, index) {
                return {title: 'Позиція ' + (index + 1), subtitle: other === name ? 'Поточна' : SOURCE_NAMES[other], selected: other === name, index: index};
            }), onBack: close, onSelect: function (picked) {
                var to = picked.index;
                if (to === from) return close();
                confirm('Перемістити ' + SOURCE_NAMES[name] + ' з позиції ' + (from + 1) + ' на позицію ' + (to + 1) + '?', function () {
                    order.splice(from, 1);
                    order.splice(to, 0, name);
                    var orders = savedSourceOrders();
                    orders[type] = order;
                    Lampa.Storage.set(SOURCE_ORDER_KEY, orders);
                    close();
                }, close);
            }});
        }
        function showCategory(type, focused) {
            var items = categorySourceOrder(type).map(function (name, index) {
                var status = !sourceVisible(name) ? 'Приховано' : !sourceAllowed(name) ? 'Російські джерела вимкнено' : '';
                return {title: (index + 1) + '. ' + SOURCE_NAMES[name], subtitle: status, value: name, selected: name === focused};
            });
            items.push({title: 'Відновити стандартний порядок', reset: true});
            Lampa.Select.show({title: 'Пріоритетність · ' + CONTENT_TYPE_NAMES[type], items: items,
                onBack: function () { showCategories(type); },
                onSelect: function (picked) { if (picked.reset) reset(type); else showPositions(type, picked.value); }});
        }
        function showCategories(focused) {
            var items = Object.keys(CONTENT_TYPE_NAMES).map(function (type) {
                return {title: CONTENT_TYPE_NAMES[type], value: type, selected: type === focused};
            });
            items.push({title: 'Відновити порядок усіх категорій', reset: true});
            Lampa.Select.show({title: 'Пріоритетність джерел', items: items,
                onBack: function () { Lampa.Controller.toggle(back); },
                onSelect: function (picked) { if (picked.reset) reset(); else showCategory(picked.value); }});
        }
        showCategories();
    }

    // A card that only has a Japanese name: AniList (public, free, open to any origin) turns it into the romaji and English titles, which
    // is how AniLibria and most Latin-script catalogues name anime. The hit must have the same native title, or the same year.
    function anilistTitles(movie, done, scope) {
        var finished = false;
        function finish(list) { if (!finished) { finished = true; clearTimeout(timer); done(list || []); } }
        var timer = setTimeout(function () { finish([]); }, 4500);
        trackRequest(scope, {abort: function () { finished = true; clearTimeout(timer); }});
        try {
            var original = String(movie.original_name || movie.original_title || '');
            if (!/[぀-ヿ㐀-鿿]/.test(original)) return finish([]);
            var year = parseInt(String(movie.first_air_date || movie.release_date || '').slice(0, 4), 10) || 0;
            var flat = function (value) { return String(value || '').replace(/[\s　・!！?？~～\-]+/g, ''); };
            ajaxScoped({
                url: 'https://graphql.anilist.co', type: 'POST', contentType: 'application/json', dataType: 'json', timeout: 4000, cache: false,
                data: JSON.stringify({query: 'query($s:String){Page(perPage:5){media(search:$s,type:ANIME,sort:SEARCH_MATCH){seasonYear title{romaji english native}}}}', variables: {s: original}}),
                success: function (data) {
                    var list = (data && data.data && data.data.Page && data.data.Page.media) || [];
                    var hit = list.filter(function (m) { return m && m.title && flat(m.title.native) === flat(original); })[0] ||
                        (list[0] && year && Math.abs((list[0].seasonYear || 0) - year) <= 1 ? list[0] : null);
                    finish(hit ? [hit.title.romaji, hit.title.english].filter(Boolean) : []);
                },
                error: function () { finish([]); }
            }, scope);
        } catch (e) { finish([]); }
    }

    function failureText(xhr, directReason) {
        var home = homeProxy();
        var status = xhr && xhr.status ? 'проксі: HTTP ' + xhr.status : 'проксі: помилка мережі';
        // The helper explains upstream failures in its JSON body (e.g. {"error": "HTTP 403"} when AniTube refuses its address).
        try {
            var said = xhr && xhr.responseText && repairText(JSON.parse(xhr.responseText).error);
            if (said) status += ' – ' + String(said).slice(0, 80);
        } catch (e) {}
        var hint = '';
        if (!home && !(window.Lampa && Lampa.Platform && Lampa.Platform.is('android'))) hint = ' На цьому пристрої потрібен домашній проксі: Налаштування → ДубльUA.';
        else if (home && /^http:/i.test(home) && window.location && window.location.protocol === 'https:') hint = ' Lampa відкрита через https, тож браузер блокує http-проксі.';
        var note = (xhr && xhr.boxNote) || boxNote;
        return '(' + (note ? note + '; ' : '') + 'напряму: ' + directReason + '; ' + status + ')' + hint;
    }

    // ---- Names ---------------------------------------------------------------------------------------------------
    function unique(values) { return values.filter(function (v, i) { return v && values.indexOf(v) === i; }); }
    // Names to search for, best first. Card titles can be whole sentences (the helpers refuse queries over 200 characters and
    // AniTube's search finds nothing for them anyway), so a long title is cut to its first words and only that is tried.
    function searchTerms(movie) {
        var terms = [];
        [movie.title, movie.original_title, movie.name, movie.original_name].forEach(function (name) {
            var clean = shortName(name);
            if (clean) terms.push(clean);
        });
        return unique(terms);
    }
    function shortName(value) {
        var clean = String(value || '').replace(/\s+/g, ' ').trim();
        if (clean.length > 60) {
            var words = clean.split(' ');
            clean = words.slice(0, 5).join(' ');
            if (clean.length > 60) clean = clean.slice(0, 60).replace(/\s+\S*$/, '');
        }
        return clean;
    }
    // The card's other names that Lampa already carries from TMDB (English, romaji, other languages), best countries first.
    function alternativeNames(movie) {
        var data = movie && movie.alternative_titles;
        var list = (data && (data.titles || data.results)) || [];
        var rank = {US: 0, GB: 0, JP: 1};
        return list.filter(function (entry) { return entry && entry.title; }).map(function (entry, index) {
            var country = String(entry.iso_3166_1 || '').toUpperCase();
            return {title: String(entry.title), order: (rank.hasOwnProperty(country) ? rank[country] : 2) * 1000 + index};
        }).sort(function (x, y) { return x.order - y.order; }).map(function (entry) { return entry.title; });
    }
    // Names grouped by script, searched in this order and never all at once: [0] Ukrainian/Russian, [1] English/romaji, [2] Japanese etc.
    // A source tries the first group, and only when that finds nothing moves to the next one.
    // `lang` ('uk' or 'ru') is the language of the source: its own spelling is asked first and the other one stays only as a fallback.
    var RU_ONLY_LETTERS = /[ыэъё]/i, UK_ONLY_LETTERS = /[іїєґ]/i;
    function sourceLanguage(name) { return RUSSIAN_SOURCES[name] ? 'ru' : 'uk'; }
    function nameTiers(movie, extra, lang) {
        var tiers = [[], [], []], seen = {}, caps = [4, 5, 1];
        [movie.title, movie.name, movie.original_title, movie.original_name].concat(extra || [], alternativeNames(movie)).forEach(function (raw) {
            var name = shortName(raw), key = name.toLowerCase();
            if (!name || seen[key]) return;
            seen[key] = true;
            tiers[/[а-яіїєґё]/i.test(name) ? 0 : /[a-z]/i.test(name) ? 1 : 2].push(name);
        });
        var avoid = lang === 'ru' ? UK_ONLY_LETTERS : lang === 'uk' ? RU_ONLY_LETTERS : null;
        if (avoid) {
            tiers[0] = tiers[0].map(function (name, index) { return {name: name, index: index, other: avoid.test(name) ? 1 : 0}; })
                .sort(function (x, y) { return (x.other - y.other) || (x.index - y.index); }).map(function (entry) { return entry.name; });
        }
        return tiers.map(function (tier, index) { return tier.slice(0, caps[index]); });
    }
    // Every name of the card in full (no five-word cut), without repeats; what a candidate's names are compared with.
    function fullNames(movie, extra) {
        var seen = {}, out = [];
        [movie.title, movie.name, movie.original_title, movie.original_name].concat(extra || [], alternativeNames(movie)).forEach(function (raw) {
            var name = String(raw || '').replace(/\s+/g, ' ').trim(), low = name.toLowerCase();
            if (name && !seen[low]) { seen[low] = true; out.push(name); }
        });
        return out;
    }
    function normalize(value) { return String(value || '').toLowerCase().replace(/[^a-zа-яіїєґ0-9]+/g, ' ').trim(); }
    // Of the names a site strings together ("A / B / C"), the one to show: the card's own title if it is there, otherwise the Ukrainian name
    // that shares the most words with it, otherwise the first.
    function pickName(parts, shown) {
        var target = normalize(shown);
        var same = target ? parts.filter(function (part) { return normalize(part) === target; })[0] : null;
        if (same) return same;
        var wanted = nameWords(shown), best = parts[0], bestScore = -1;
        parts.forEach(function (part) {
            var own = nameWords(part);
            var shared = wanted.filter(function (w) { return own.some(function (o) { return sameWord(o, w); }); }).length;
            var score = shared * 10 + (/[а-яіїєґё]/i.test(part) ? 5 : 0) - (/\//.test(part) ? 1 : 0);
            if (score > bestScore) { best = part; bestScore = score; }
        });
        return best;
    }
    function sentence(value) {
        var low = String(value || '').toLowerCase();
        return low.charAt(0).toUpperCase() + low.slice(1);
    }
    // A team's default player: Moon when it has at least Ashdi's episodes, then Ashdi, then the first that works.
    function preferredVoice(voices, label) {
        var team = voices.filter(function (v) { return v.label === label && v.supported !== false; });
        var ashdi = team.filter(function (v) { return v.player === 'Ashdi'; })[0];
        var moon = team.filter(function (v) { return v.player === 'Moon'; })[0];
        var best = moon && (!ashdi || moon.episodes.length >= ashdi.episodes.length) ? moon : ashdi || team[0];
        return voices.indexOf(best);
    }
    // "ОЗВУЧЕННЯ" + "QTV" -> "Озвучення · QTV"
    function voiceLabel(source) { return sentence(source.mode) + (source.variant ? ' · ' + source.variant : ''); }
    // Preserve meaningful source titles; replace a generic film label with the selected title for display only.
    // The number is also used as the watch-progress key, so it is read from the title only (stream file names do not match AniTube's numbering).
    function episodeInfo(raw, filmTitle) {
        var title = String(raw || '').replace(/\s+/g, ' ').trim();
        var plain = title.match(/^(?:(?:серія|серия|епізод|эпизод|ep\.?|episode)\s*[#№]?\s*)?(\d+)\s*(?:серія|серії|серій|серия|серии|серий|епізод|эпизод|ep\.?|episode)?$/i);
        var parsed = plain ? parseInt(plain[1], 10) : 0;
        var number = parsed > 0 ? parsed : 0;
        var label = number ? 'Серія ' + number : title;
        if (filmTitle && /^(?:фільм|фильм|film|movie|відео)?$/i.test(label)) label = filmTitle;
        return {number: number, label: label, original: title};
    }
    function cleanPlayer(on) {
        var body = $('body')[0];
        if (body && body.classList) body.classList.toggle('anitube-player', !!on);
    }
    // The version is told once per launch of Lampa (the first video), not on every episode; it is always in the plugin's settings.
    var versionNoticeShown = false;
    function playbackVersion(work, owner) {
        if (!work || work.anitube_owner !== owner) return;
        if (work.anitube_version_shown) { delete work.anitube_version_shown; return; }
        if (versionNoticeShown) return;
        versionNoticeShown = true;
        Lampa.Noty.show('ДубльUA v' + VERSION + (work.title ? ' · ' + work.title : ''));
    }

    // Indices only: the caller's entries and progress objects are never reordered in place.
    // Numbered episodes sort numerically; specials with no number remain after them in source order.
    function episodeOrder(entries, descending) {
        return entries.map(function (entry, index) { return index; }).sort(function (a, b) {
            var x = entries[a].info.number, y = entries[b].info.number;
            if (x && y) return (descending ? y - x : x - y) || a - b;
            if (x || y) return x ? -1 : 1;
            return a - b;
        });
    }

    // ---- Episode screen --------------------------------------------------------------------------------------------
    // A page of its own (header, voice/season chips, episode cards with stills), laid out like the UAKino plugin's series page.
    function plural(n, one, few, many) {
        var m = Math.abs(n) % 100, d = m % 10;
        return m > 10 && m < 20 ? many : d > 1 && d < 5 ? few : d === 1 ? one : many;
    }
    function rememberedTitle(choice, source) {
        var title = choice.titles && choice.titles[source];
        return title || (choice.source === source || (!choice.source && source === 'anitube') ? choice : {});
    }
    function component(object) {
        var self = this;
        var movie = object.movie || {};
        var html, scroll, body, rows = [], cur = {r: 0, c: 0};
        var results = [], item = null, voices = [], voiceIndex = 0, entries = [], closed = false, manual = '', tmdbCache = {}, tmdbPending = {}, token = 0;
        var titleLookupsPending = false, searchRequestId = 0, refreshSearch = null, finishSearch = null;
        var attempted = [], sourceState = {}, attemptTimer = null, attemptUntil = 0, cancelUafilms = null, cancelPlay = null, refreshEpisodes = null;
        var searchScope, sourceScope, titleScope = {requests: []};
        var isTv = !!(movie.media_type === 'tv' || movie.name || movie.number_of_seasons || movie.first_air_date);
        // The star on the card asked for this title to be followed as soon as its AniTube page is opened; used once.
        var pendingFollow = !!object.follow;
        object.follow = false;
        // Newest-first or oldest-first belongs to one title (anitube_choice[<id>].order). Without a hand-made choice it follows
        // the viewer: someone caught up with the series sees the newest episode on top; someone at the beginning starts from episode 1.
        var descending = false;

        function saved(key) { var all = Lampa.Storage.get('anitube_choice', '{}'); return (all && all[key]) || {}; }
        function episodeHashContext() {
            var origs = unique([movie.original_title, movie.original_name].filter(Boolean));
            if (!origs.length) origs = unique([movie.title, movie.name].filter(Boolean));
            var s = isTv ? (tmdbSeason() || (isMultiSeason(source) ? season : 0) || (results.length <= 1 ? 1 : 0)) : 0;
            return {origs: origs, season: s, suffix: isMultiSeason(source) ? '#s' + season : '', matched: !!(item && item.matched !== false), url: item ? item.url : ''};
        }
        function episodeHashes(episode, info, hashCtx) {
            if (!item) return [];
            var hctx = hashCtx || episodeHashContext();
            var legacy = Lampa.Utils.hash(hctx.url + hctx.suffix + ':' + (info.number || info.original));
            var list = [];
            function add(h) { if (h && list.indexOf(h) < 0) list.push(h); }
            if (hctx.matched) {
                if (isTv) {
                    if (hctx.season > 0 && info.number > 0) {
                        hctx.origs.forEach(function (orig) { add(Lampa.Utils.hash([hctx.season, hctx.season > 10 ? ':' : '', info.number, orig].join(''))); });
                        if (movie.id) add(Lampa.Utils.hash('anitube:card:' + movie.id + ':s' + hctx.season + ':e' + info.number));
                    }
                } else {
                    hctx.origs.forEach(function (orig) { add(Lampa.Utils.hash(orig)); });
                    if (movie.id) add(Lampa.Utils.hash('anitube:card:' + movie.id + ':movie'));
                }
            }
            add(legacy);
            if (info.number && info.original && String(info.number) !== info.original) {
                add(Lampa.Utils.hash(hctx.url + hctx.suffix + ':' + info.original));
            }
            return list;
        }
        function episodeHash(episode, info) {
            return episodeHashes(episode, info)[0];
        }
        function readTimeline(hash) {
            var view = (Lampa.Timeline && typeof Lampa.Timeline.view === 'function' && Lampa.Timeline.view(hash)) || null;
            return view && typeof view === 'object' ? view : {percent: 0, time: 0, duration: 0, hash: hash};
        }
        // Combines Lampa's standard episode hash (shared across sources & plugins) with legacy URL/raw-title hashes so old watched marks stay intact.
        function episodeTimeline(episode, info, hashCtx) {
            var hashes = episodeHashes(episode, info, hashCtx);
            var primary = readTimeline(hashes[0]);
            var best = primary;
            for (var i = 1; i < hashes.length; i++) {
                var alt = readTimeline(hashes[i]);
                var bp = Number(best.percent) || 0, ap = Number(alt.percent) || 0;
                var bt = Number(best.time) || 0, at = Number(alt.time) || 0;
                if (ap > bp || (ap === bp && at > bt)) best = alt;
            }
            if (best !== primary) {
                primary.percent = Number(best.percent) || 0;
                primary.time = Number(best.time) || 0;
                primary.duration = Number(best.duration) || 0;
            }
            return {view: primary, hashes: hashes};
        }
        var mirroringTimeline = false;
        function mirrorTimeline(entry) {
            if (mirroringTimeline || !entry || !entry.timelineHashes || entry.timelineHashes.length < 2) return;
            if (!window.Lampa || !Lampa.Timeline || typeof Lampa.Timeline.update !== 'function') return;
            var current = readTimeline(entry.timeline.hash);
            var p = Math.max(Number(current.percent) || 0, Number(entry.timeline.percent) || 0);
            var t = Math.max(Number(current.time) || 0, Number(entry.timeline.time) || 0);
            var d = Math.max(Number(current.duration) || 0, Number(entry.timeline.duration) || 0);
            if (!(p > 0 || t > 0)) return;
            mirroringTimeline = true;
            try {
                entry.timelineHashes.forEach(function (h) {
                    var target = readTimeline(h);
                    var tp = Number(target.percent) || 0, tt = Number(target.time) || 0;
                    if (p > tp || (p === tp && t > tt)) {
                        target.percent = p; target.time = t; target.duration = d;
                        Lampa.Timeline.update(target);
                    }
                });
            } catch (e) {}
            mirroringTimeline = false;
        }
        function setEpisodeWatched(entry, watched) {
            if (!entry || !entry.timelineHashes || !window.Lampa || !Lampa.Timeline || typeof Lampa.Timeline.update !== 'function') return;
            mirroringTimeline = true;
            try {
                entry.timelineHashes.forEach(function (h) {
                    var target = readTimeline(h);
                    var dur = watched ? (Number(target.duration) || Number(entry.timeline && entry.timeline.duration) || 1) : 0;
                    target.percent = watched ? 100 : 0;
                    target.time = watched ? dur : 0;
                    target.duration = dur;
                    Lampa.Timeline.update(target);
                });
            } catch (e) {}
            mirroringTimeline = false;
            var refreshed = episodeTimeline(entry.sourceEpisode, entry.info);
            entry.timeline = refreshed.view;
            entry.timelineHashes = refreshed.hashes;
        }
        // True when at most two numbered episodes are left after the last one this viewer started.
        function buildVoiceEntries(voice) {
            if (!item || !voice) return [];
            var hctx = episodeHashContext();
            var built = voice.episodes.map(function (episode) {
                var info = episodeInfo(episode.title, item.title);
                var tl = episodeTimeline(episode, info, hctx);
                var entry = {url: episode.url, ref: episode.ref, kind: episode.kind, wantSubtitles: episode.subtitles, subtitles: episode.subs, quality: episode.quality || 0, supported: voice.supported !== false, player: voice.player || '', info: info, title: info.label, sourceEpisode: episode, timeline: tl.view, timelineHashes: tl.hashes};
                if (episode.stream) entry.stream = episode.stream;
                if (episode.streamInfo) { entry.streamInfo = episode.streamInfo; entry.streamInfoUrl = episode.streamInfoUrl || episode.stream || episode.url; }
                return entry;
            });
            return episodeOrder(built, false).map(function (index) { return built[index]; });
        }
        function caughtUp(voice, prebuilt) {
            if (!item || !voice) return false;
            var numbers = [], last = 0;
            if (prebuilt) {
                prebuilt.forEach(function (entry) {
                    var num = entry.info && entry.info.number;
                    if (!num) return;
                    numbers.push(num);
                    if (entry.timeline && entry.timeline.percent > 0 && num > last) last = num;
                });
            } else {
                var hctx = episodeHashContext();
                voice.episodes.forEach(function (episode) {
                    var info = episodeInfo(episode.title, item.title);
                    if (!info.number) return;
                    numbers.push(info.number);
                    var view = episodeTimeline(episode, info, hctx).view;
                    if (view && view.percent > 0 && info.number > last) last = info.number;
                });
            }
            return last > 0 && numbers.filter(function (n) { return n > last; }).length <= 2;
        }
        function orderFor(voice, prebuilt) {
            var own = saved(key).order;
            return own === 'desc' || own === 'asc' ? own === 'desc' : caughtUp(voice, prebuilt);
        }
        // The player the owner picked by hand wins; otherwise the team's default. This is the variant a voice opens.
        function voiceFor(label, preferredPlayer) {
            var player = preferredPlayer !== undefined ? preferredPlayer : saved(key).player;
            var picked = !player ? -1 : voices.findIndex(function (v) { return v.label === label && v.player === player && v.supported !== false; });
            if (picked < 0) picked = preferredVoice(voices, label);
            return picked < 0 ? voices.findIndex(function (v) { return v.label === label; }) : picked;
        }
        // A hand-typed name belongs to one source: a romaji name typed for AniLibria must not become UAFilms' or AniTube's query.
        function manualFor(name) {
            var queries = saved(key).queries;
            return (queries && typeof queries === 'object' && queries[name]) || '';
        }
        // Before 2.0.1 one name was kept per card; it stays with the source that was remembered then.
        function migrateQuery() {
            var choice = saved(key);
            if (!choice.query || (choice.queries && typeof choice.queries === 'object')) return;
            var queries = {};
            queries[choice.source || 'anitube'] = choice.query;
            remember(key, {queries: queries, query: ''});
        }
        function remember(key, value) {
            var all = Lampa.Storage.get('anitube_choice', '{}');
            if (!all || typeof all !== 'object') all = {};
            all[key] = Object.assign(all[key] || {}, value, {_at: Date.now()});
            var keys = Object.keys(all);
            if (keys.length > 250) {
                keys.sort(function (a, b) { return ((all[a] && all[a]._at) || 0) - ((all[b] && all[b]._at) || 0); });
                keys.slice(0, keys.length - 250).forEach(function (old) { if (old !== key) delete all[old]; });
            }
            Lampa.Storage.set('anitube_choice', all);
        }
        var key = String(movie.id || movie.original_title || movie.title || '');
        var forcedAnitube = object.aniSource === 'anitube' && sourceAllowed('anitube');
        var source = forcedAnitube ? 'anitube' : sourceOrderFor(movie)[0] || '';
        object.aniSource = '';
        var cancelQualityProbe = null;
        var qualityCache = {}, qualityBusy = 0, qualityQueue = [], streamMetadata = {}, streamWaiting = {}, qualityFocusTimer = null, collectionDirty = true, watchedDirty = false, lastScrollRow = -1;
        var extraTerms = [], extraRu = '', lastQueries = [], openSeq = 0, seasonOrder = [];
        // Extra names for a source in its own language; scoring compares a result with every name the card has.
        function termsFor(lang) { return lang === 'ru' && extraRu ? [extraRu].concat(extraTerms) : extraTerms; }
        function allTerms() { return extraRu ? extraTerms.concat([extraRu]) : extraTerms; }
        var playSeq = 0, launching = false;
        var playbackMessage = '', moonWatchStop = null, moonQualityStop = null, playbackListener = null, playerCloseListener = null, timelineListener = null, refreshWatched = null;
        var playbackOwner = 'anitube-' + Date.now() + '-' + Math.random();
        var seasons = {}, season = 0;
        function playbackStatus(code, message) {
            if (closed) return;
            playbackMessage = (code ? code + ' · ' : '') + message;
            if (body) body.find('.atp-playback-status').text(playbackMessage);
            if (code) Lampa.Noty.show(playbackMessage, {time: 12000});
        }
        function active() { return Lampa.Activity.active() && Lampa.Activity.active().activity === self.activity; }
        function menuOpen() {
            var controller = Lampa.Controller.enabled && Lampa.Controller.enabled();
            return controller && /^(select|modal|input|keyboard)$/.test(controller.name);
        }
        function stopSearch() {
            searchRequestId++;
            refreshSearch = finishSearch = null;
            cancelRequests(searchScope);
        }
        function stopAttempt() {
            clearTimeout(attemptTimer);
            attemptTimer = null;
            stopSearch();
            cancelRequests(sourceScope);
        }
        function invalidateWork() {
            openSeq++;
            playSeq++;
            launching = false;
            clearTimeout(qualityFocusTimer);
            qualityFocusTimer = null;
            qualityQueue.length = 0;
            stopAttempt();
            refreshEpisodes = null;
            if (cancelQualityProbe) { cancelQualityProbe(); cancelQualityProbe = null; }
            if (cancelUafilms) { cancelUafilms(); cancelUafilms = null; }
            if (cancelPlay) { cancelPlay(); cancelPlay = null; }
        }
        function beginAttempt() {
            sourceScope = {requests: []};
            attemptUntil = Date.now() + SEARCH_BUDGET;
            var mine = attemptTimer = setTimeout(function () {
                if (finishSearch) finishSearch();
                if (!closed && attemptTimer === mine) self.empty(SOURCE_NAMES[source] + ': минув час очікування.');
            }, SEARCH_BUDGET);
        }
        function markSourceChecked() {
            if (source && attempted.indexOf(source) < 0) attempted.push(source);
        }
        function optionalProbeBudget() {
            return attemptTimer === null ? 1200 : Math.max(0, Math.min(1200, attemptUntil - Date.now() - 100));
        }
        function searchScreen() {
            var checked = attempted.filter(function (name) { return name !== source && SOURCE_NAMES[name]; }).map(function (name) { return SOURCE_NAMES[name]; });
            var note = 'Шукаю на ' + SOURCE_NAMES[source] + '…' + (checked.length ? ' (перевірено: ' + checked.join(', ') + ')' : '');
            self.draw(note, true);
            self.activity.loader(false);
            self.start(true);
        }
        function restartSource(name) {
            invalidateWork();
            source = name;
            manual = manualFor(source);
            results = []; item = null; voices = []; voiceIndex = 0; seasons = {}; season = 0;
            playbackMessage = '';
            beginAttempt();
            searchScreen();
            self.search();
        }

        function scheduleQuality(entry, update, tok, immediate) {
            clearTimeout(qualityFocusTimer);
            qualityFocusTimer = null;
            if (!entry || source === 'uafilms') return;
            if (immediate || entry.quality || qualityCache[entry.url]) {
                self.inspectQuality(entry, update, tok);
                return;
            }
            qualityFocusTimer = setTimeout(function () {
                qualityFocusTimer = null;
                if (!closed && tok === token) self.inspectQuality(entry, update, tok);
            }, 280);
        }
        function focusAt(r, c, immediate) {
            if (!rows.length) return;
            r = Math.max(0, Math.min(rows.length - 1, r));
            c = Math.max(0, Math.min(rows[r].length - 1, c));
            cur.r = r; cur.c = c;
            var el = rows[r][c];
            scheduleQuality(el && el.atEntry, el && el.atQuality, token, immediate);
            // Re-read Lampa's focusable collection only when the list DOM actually changed.
            if (collectionDirty) {
                collectionDirty = false;
                Lampa.Controller.collectionSet(scroll.render());
            }
            Lampa.Controller.collectionFocus(el, scroll.render());
            // Horizontal movement within a single-line chip row does not need a scroll reflow.
            if (r !== lastScrollRow || rows[r].length > 8) {
                lastScrollRow = r;
                try { scroll.update(el && el._atJQ ? el._atJQ : $(el), true); } catch (e) {}
            }
        }
        function chip(label, value, on, enter, dropdown) {
            var node = $('<div class="atp-chip selector' + (on ? ' atp-chip--on' : '') + '"><span class="atp-chip__l"></span><span class="atp-chip__v"></span></div>');
            node.find('.atp-chip__l').text(label);
            node.find('.atp-chip__v').text(value || '');
            if (dropdown) node.find('.atp-chip__v').append(CHEVRON);
            node.on('hover:enter', enter);
            if (node[0]) node[0]._atJQ = node;
            return node;
        }
        function addRow(nodes) {
            var row = $('<div class="atp__row"></div>');
            var r = rows.length;
            nodes.forEach(function (node, c) {
                node.on('hover:focus', function () {
                    if (cur.r === r && cur.c === c) return;
                    cur.r = r; cur.c = c;
                });
                row.append(node);
            });
            body.append(row);
            rows.push(nodes.map(function (node) { return node[0]; }));
        }
        function seasonOf(result) {
            return result.seasonNo || seasonNumberIn(result.title);
        }
        // Season numbers from the names ("2 сезон", "2nd Season", "... 2"). Within one show (same franchise), if some releases carry a number
        // above 1 and the earliest one has none, that one is season 1.
        function assignSeasons(list) {
            list.forEach(function (r) {
                r.seasonNo = [r.title].concat(r.names || []).reduce(function (n, value) { return n || seasonNumberIn(value); }, 0);
            });
            list.forEach(function (r) {
                if (r.seasonNo) return;
                var group = list.filter(function (x) { return x === r || sameFranchise(x, r); });
                if (!group.some(function (x) { return x.seasonNo > 1; })) return;
                var earliest = group.filter(function (x) { return !x.seasonNo; }).sort(function (x, y) { return (parseInt(x.year, 10) || 0) - (parseInt(y.year, 10) || 0); })[0];
                if (earliest === r) r.seasonNo = 1;
            });
        }
        function seasonLabel(result) {
            var number = seasonOf(result);
            var name = String(result.title || '');
            var label = number ? 'Сезон ' + number : (name.length > 26 ? name.slice(0, 25) + '…' : name);
            return result.year ? label + ' · ' + result.year : label;
        }
        // AniTube keeps every season on its own page, so TMDB's season is only matched by the number in the title (or "1" for the first one).
        function tmdbSeason() {
            if (!isTv || !movie.id || !item) return 0;
            if (isMultiSeason(source)) return season;
            if (source === 'animeon') return seasonOf(item) || (item.ref && item.ref.season) || 0;
            return seasonOf(item) || (results.length <= 1 || results.indexOf(item) === 0 ? 1 : 0);
        }
        function loadSeason(number, onUpdate) {
            if (!number) return Promise.resolve({});
            if (tmdbCache[number]) {
                if (onUpdate) onUpdate(tmdbCache[number]);
                return Promise.resolve(tmdbCache[number]);
            }
            if (tmdbPending[number]) {
                if (onUpdate) tmdbPending[number].update = onUpdate;
                return tmdbPending[number].promise;
            }
            var task = tmdbPending[number] = {update: onUpdate};
            var resolve;
            task.promise = new Promise(function (done) { resolve = done; });
            // Late metadata stays cached but the episode list never waits beyond this interval.
            var timer = setTimeout(function () { resolve({}); }, 500);
            task.cancel = function () { clearTimeout(timer); resolve({}); };
            try {
                Lampa.Api.seasons(movie, [number], function (data) {
                    if (closed) return;
                    var episodes = {}, count = 0;
                    var list = data && data[number] && data[number].episodes;
                    (Array.isArray(list) ? list : []).forEach(function (e) {
                        if (e && e.episode_number > 0) { episodes[e.episode_number] = e; count = Math.max(count, Number(e.episode_number)); }
                    });
                    episodes.__count = count;
                    tmdbCache[number] = episodes;
                    delete tmdbPending[number];
                    clearTimeout(timer);
                    resolve(episodes);
                    if (task.update) task.update(episodes);
                });
            } catch (e) {
                delete tmdbPending[number];
                clearTimeout(timer);
                resolve({});
            }
            return task.promise;
        }

        // The card's own title unless it is written in Japanese/Chinese/Korean letters; then the Ukrainian/English name from TMDB.
        function displayName() {
            var cjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/, own = movie.title || movie.name || '';
            return own && !cjk.test(own) ? own : (extraTerms[0] || orderTerms(searchTerms(movie))[0] || own);
        }

        this.create = function () {
            html = $('<div class="atp"></div>');
            scroll = new Lampa.Scroll({mask: false, over: true, step: 250});
            try { scroll.minus(); } catch (e) {}
            body = $('<div class="atp__body"></div>');
            scroll.append(body);
            html.append(scroll.render());
            if (Lampa.Player.listener && Lampa.Player.listener.follow) {
                playbackListener = function (work) {
                    playbackVersion(work, playbackOwner);
                    cleanPlayer(work && work.anitube_owner === playbackOwner);
                    if (!work || work.anitube_owner !== playbackOwner) restoreNativePlayback(playbackOwner);
                    if (moonWatchStop) { moonWatchStop(); moonWatchStop = null; }
                    if (moonQualityStop) { moonQualityStop(); moonQualityStop = null; }
                    if (work && work.anitube_owner === playbackOwner) {
                        moonWatchStop = watchMoonPlayback(work, playbackStatus, function () {
                            if (closed || !tvPlatform()) return;
                            var index = entries.findIndex(function (entry) { return entry.url === work.anitube_source_url; });
                            var next = entries[index + 1];
                            if (index >= 0 && next) self.resolve(next, function () {}, function () {});
                        });
                        if (work.anitube_moon && tvPlatform()) moonQualityStop = watchMoonQuality();
                    }
                };
                Lampa.Player.listener.follow('start', playbackListener);
                playerCloseListener = function () {
                    launching = false;
                    restoreNativePlayback(playbackOwner);
                    cleanPlayer(false);
                    entries.forEach(mirrorTimeline);
                    watchedDirty = true;
                    if (refreshWatched) refreshWatched();
                    if (refreshEpisodes) refreshEpisodes();
                };
                Lampa.Player.listener.follow('destroy', playerCloseListener);
            }
            if (Lampa.Timeline && Lampa.Timeline.listener && Lampa.Timeline.listener.follow) {
                timelineListener = function (event) {
                    if (closed || mirroringTimeline || !entries.length) return;
                    var h = event && event.data && event.data.hash;
                    if (h) {
                        var hit = entries.filter(function (entry) { return entry.timelineHashes && entry.timelineHashes.indexOf(h) >= 0; })[0];
                        if (!hit) return;
                        mirrorTimeline(hit);
                    }
                    watchedDirty = true;
                    if (refreshWatched) refreshWatched();
                };
                Lampa.Timeline.listener.follow('update', timelineListener);
            }
            migrateQuery();
            manual = manualFor(source);
            if (!source) {
                self.empty('Усі джерела для цієї картки приховані або вимкнені. Увімкни потрібні: Налаштування → ДубльUA → Показати / сховати джерела.');
                return this.render();
            }
            var initialOrder = sourceOrderFor(movie);
            var useBestQuality = !forcedAnitube && !manual && bestQualitySourceEnabled() && autoSourceSwitchEnabled() && initialOrder.length > 1;
            if (!useBestQuality) {
                beginAttempt();
                searchScreen();
                // AniTube can reuse an exact detail page when it is already the chosen source.
                var choice = rememberedTitle(saved(key), source);
                if (source === 'anitube' && /^https:\/\/anitube\.in\.ua\/\d+-[^/?#]+\.html$/.test(choice.title || '')) {
                    var selected = {url: choice.title, title: choice.name || displayName(), matched: !!choice.name && titleScore([choice.name], fullNames(movie, []).map(nameWords).filter(function (n) { return n.length; })) > 0};
                    results = [selected];
                    self.openTitle(selected);
                    return this.render();
                }
            }
            // Fetch additional names in the background while the card's own title is searched.
            var gathered = [], waiting = 2;
            titleLookupsPending = true;
            function got(index, list) {
                if (closed) return;
                gathered[index] = list || [];
                if (index === 0 && list && list.ru) extraRu = list.ru;
                waiting--;
                extraTerms = unique((gathered[0] || []).concat(gathered[1] || []));
                titleLookupsPending = waiting > 0;
                if (refreshSearch) refreshSearch();
            }
            tmdbTitles(movie, function (list) { got(0, list); }, titleScope);
            anilistTitles(movie, function (list) { got(1, list); }, titleScope);
            if (useBestQuality) probeBestQualitySource(initialOrder);
            else self.search();
            return this.render();
        };

        this.loading = function (status) {
            if (closed) return;
            if (status && attemptTimer !== null) return;
            if (!status) {
                if (attemptTimer !== null) markSourceChecked();
                stopAttempt();
            }
            this.activity.loader(!!status);
            if (!status && active() && !menuOpen()) this.activity.toggle();
        };

        // The header and the chips are always drawn; below them come the message, the choice of title or the episodes.
        // A film has one "episode": the count is only told for series.
        function countNote(v) { return (isTv || v.episodes.length > 1) ? 'Серій: ' + v.episodes.length : ''; }

        var SOURCE_STATE_LABELS = {ok: 'знайдено', empty: 'не знайдено', error: 'помилка'};
        function sourceMenuEntry(entry) {
            var tag = SOURCE_STATE_LABELS[sourceState[entry.value]];
            return tag ? Object.assign({}, entry, {subtitle: entry.subtitle + ' · ' + tag}) : entry;
        }
        function skeletonCards(count) {
            var wrap = $('<div class="atp__list atp__list--skel"></div>');
            for (var i = 0; i < count; i++) {
                wrap.append('<div class="atp-skel"><div class="atp-skel__img"></div><div class="atp-skel__body"><div class="atp-skel__line atp-skel__line--w"></div><div class="atp-skel__line atp-skel__line--m"></div><div class="atp-skel__line atp-skel__line--s"></div></div></div>');
            }
            return wrap;
        }
        this.draw = function (message, loadingSkeleton) {
            if (closed) return;
            var current = ++token;
            clearTimeout(qualityFocusTimer);
            qualityFocusTimer = null;
            qualityQueue.length = 0;
            refreshWatched = null;
            body.empty();
            rows = [];
            collectionDirty = true;
            lastScrollRow = -1;
            watchedDirty = false;
            var voice = voices[voiceIndex];
            var prebuilt = !message && item && voice && voice.episodes && voice.episodes.length ? buildVoiceEntries(voice) : null;
            if (voice && voice.episodes && voice.episodes.length) sourceState[source] = 'ok';
            var head = $('<div class="atp__head"><div class="atp__title"></div><div class="atp__meta"></div></div>');
            head.find('.atp__title').text(item ? item.title : (movie.title || movie.name || 'ДубльUA'));
            var meta = [];
            if (voice && (isTv || voice.episodes.length > 1)) meta.push(voice.episodes.length + ' ' + plural(voice.episodes.length, 'серія', 'серії', 'серій'));
            if (results.length > 1) meta.push(results.length + ' ' + plural(results.length, 'варіант', 'варіанти', 'варіантів') + ' на ' + SOURCE_NAMES[source]);
            // For tracing "the page shows one anime and the player plays another": the id of the opened release/title is printed on the page.
            if (item && item.ref && item.ref.id) meta.push('№ ' + item.ref.id);
            head.find('.atp__meta').text(meta.join(' · '));
            body.append(head);
            body.append($('<div class="atp-playback-status"></div>').text(playbackMessage));

            var first = [], voiceColumn = 0, playerColumn = 0;
            // Releases of the same show are its seasons; everything else that was found is another candidate, kept out of the chip rows.
            var related = item ? results.filter(function (r) { return r === item || (isTv && sameFranchise(r, item)); }) : [];
            var others = item ? results.filter(function (r) { return related.indexOf(r) < 0; }) : [];
            first.push(chip('Джерело', SOURCE_NAMES[source], false, function () {
                Lampa.Select.show({
                    title: 'Джерело серій',
                    items: sourceMenu([
                        {group: 'Аніме (укр)', title: 'AniTube', subtitle: 'Озвучення й субтитри', selected: source === 'anitube', value: 'anitube'},
                        {group: 'Аніме (укр)', title: 'AnimeOn', subtitle: 'Озвучення', selected: source === 'animeon', value: 'animeon'},
                        {group: 'Аніме (рос.)', title: 'Kodik', subtitle: 'Російські озвучення та субтитри', selected: source === 'kodik', value: 'kodik', ru: true},
                        {group: 'Фільми, серіали, дорами (укр)', title: 'UAFilms', subtitle: 'Ashdi, UAflix, Moon за номером TMDB', selected: source === 'uafilms', value: 'uafilms'},
                        {group: 'Фільми, серіали, дорами (укр)', title: 'UAflix', subtitle: 'Аніме, фільми, серіали, дорами', selected: source === 'uafix', value: 'uafix'},
                        {group: 'Фільми, серіали, дорами (укр)', title: 'UA Serials', subtitle: 'Фільми, серіали, дорами, аніме', selected: source === 'uaserials', value: 'uaserials'},
                        {group: 'Фільми, серіали, дорами (укр)', title: 'Eneyida', subtitle: 'Фільми, серіали, аніме', selected: source === 'eneyida', value: 'eneyida'},
                        {group: 'Фільми, серіали, дорами (укр)', title: 'Klon UA', subtitle: 'Фільми, серіали, аніме', selected: source === 'klon', value: 'klon'},
                        {group: 'Фільми, серіали, дорами (укр)', title: 'BambooUA', subtitle: 'Дорами: дубляж і субтитри студії', selected: source === 'bamboo', value: 'bamboo'},
                        {group: 'Фільми, серіали, дорами (укр)', title: 'DoramaUA', subtitle: 'Дорами: озвучення, субтитри й автосубтитри', selected: source === 'dorama', value: 'dorama'},
                        {group: 'Російські', title: 'AniLibria', subtitle: 'Аніме (рос)', selected: source === 'anilibria', value: 'anilibria', ru: true}
                    ].map(sourceMenuEntry)),
                    onBack: function () { Lampa.Controller.toggle('content'); },
                    onSelect: function (picked) {
                        Lampa.Controller.toggle('content');
                        if (picked.value && (picked.value !== source || (attemptTimer === null && !voices.length))) self.switchSource(picked.value);
                    }
                });
            }, true));
            var labels = voices.filter(function (v, index) { return voices.findIndex(function (x) { return x.label === v.label; }) === index; });
            var variants = voice ? voices.filter(function (v) { return v.label === voice.label; }) : [];
            // A film with one dub and one player shows neither chip: there is nothing to choose (the card below names them).
            var plainFilm = !isTv && voice && voice.episodes.length === 1;
            if (voice && (labels.length > 1 || !plainFilm)) {
                voiceColumn = first.length;
                first.push(chip('Озвучення', voice.label, false, function () {
                    if (labels.length < 2) return Lampa.Noty.show('Для цього тайтлу лише один варіант озвучення');
                    var savedPlayer = saved(key).player || '';
                    Lampa.Select.show({
                        title: 'Озвучення / субтитри',
                        items: labels.map(function (v) {
                            var opens = voiceFor(v.label, savedPlayer);
                            return {title: v.label, subtitle: countNote(voices[opens]) + voiceSubtitleNote(voices[opens]).replace(/^ · /, countNote(voices[opens]) ? ' · ' : ''), selected: v.label === voice.label, index: opens};
                        }),
                        onBack: function () { Lampa.Controller.toggle('content'); },
                        onSelect: function (picked) {
                            playbackMessage = '';
                            voiceIndex = picked.index;
                            remember(key, {voice: voices[voiceIndex].label, player: savedPlayer});
                            cur.r = 0; cur.c = voiceColumn;
                            self.draw();
                            Lampa.Controller.toggle('content');
                        }
                    });
                }, true));
            }
            if (voice && voice.player && (variants.length > 1 || !plainFilm)) {
                playerColumn = first.length;
                first.push(chip('Плеєр', voice.player, false, function () {
                    Lampa.Select.show({title: 'Плеєр · ' + voice.label,
                        items: voices.map(function (v, index) { return {title: v.player, subtitle: [v.supported === false ? 'Не підтримується' : '', countNote(v)].filter(Boolean).join(' · '), selected: index === voiceIndex, index: index, label: v.label}; }).filter(function (v) { return v.label === voice.label; }),
                        onBack: function () { Lampa.Controller.toggle('content'); },
                        onSelect: function (picked) {
                            playbackMessage = '';
                            voiceIndex = picked.index;
                            remember(key, {voice: voices[voiceIndex].label, player: voices[voiceIndex].player});
                            cur.r = 0; cur.c = playerColumn;
                            self.draw();
                            Lampa.Controller.toggle('content');
                        }
                    });
                }, true));
            }
            if (others.length) {
                first.push(chip('Інші варіанти', others.length, false, function () {
                    Lampa.Select.show({
                        title: 'Інші знайдені варіанти',
                        items: others.map(function (r, index) { return {title: r.title, subtitle: r.note || '', index: index}; }),
                        onBack: function () { Lampa.Controller.toggle('content'); },
                        onSelect: function (picked) {
                            Lampa.Controller.toggle('content');
                            self.openTitle(others[picked.index]);
                        }
                    });
                }, true));
            }
            if (voice && voice.episodes.length > 1) {
                var orderColumn = first.length;
                descending = orderFor(voice, prebuilt);
                var orderButton = chip('', '', descending, function () {
                    descending = !descending;
                    remember(key, {order: descending ? 'desc' : 'asc'});
                    self.focusEpisode = false;
                    self.draw();
                    focusAt(0, orderColumn);
                });
                orderButton.attr('class', 'atp-chip atp-chip--sort selector' + (descending ? ' atp-chip--on' : ''));
                orderButton.attr('title', descending ? 'Від останньої серії' : 'Від першої серії');
                orderButton.attr('aria-label', descending ? 'Серії від останньої. Перемкнути порядок' : 'Серії від першої. Перемкнути порядок');
                orderButton.find('.atp-chip__l').append('<svg viewBox="0 0 36 24" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="M10 20V4m-5 5 5-5 5 5" fill="none" stroke="currentColor" stroke-width="2.5" opacity="' + (descending ? '1' : '.3') + '"></path><path d="M26 4v16m-5-5 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2.5" opacity="' + (descending ? '.3' : '1') + '"></path></svg>');
                first.push(orderButton);
            }
            if (source === 'anitube' && item && movie.id) {
                var following = !!followGet(movie.id), starColumn = first.length;
                var star = chip(following ? 'Стежу' : 'Стежити', '', false, function () {
                    if (followGet(movie.id)) followRemove(movie.id); else followAdd(movie, item);
                    self.draw();
                    focusAt(0, starColumn);
                });
                star.find('.atp-chip__l').text('').append(starSvg(following, 'atp-icon')).append($('<span></span>').text(following ? 'Стежу' : 'Стежити'));
                first.push(star);
            }
            // The list of followed titles is opened from the star in Lampa's header and from the bell; no chip for it on every page.
            var onlinePlugins = source === 'kodik' ? kodikOnlinePlugins() : [];
            if (onlinePlugins.length) {
                first.push(chip('Дивитися через', '', false, function () {
                    Lampa.Select.show({
                        title: 'Відкрити цей тайтл', items: onlinePlugins,
                        onBack: function () { Lampa.Controller.toggle('content'); },
                        onSelect: function (plugin) { openKodikOnline(plugin, movie); }
                    });
                }, true));
            }
            first.push(chip('Пошук', manual || '', false, function () { self.ask(); }));
            addRow(first);

            if (isMultiSeason(source)) {
                var numbers = Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; });
                if (numbers.length > 1) {
                    addRow(numbers.map(function (number) {
                        return chip('Сезон ' + number, '', number === season, function () {
                            if (number === season) return;
                            remember(key, {season: number});
                            if (source === 'uafilms') self.useUafilmsSeason(number); else if (source === 'uafix') self.useSeason(number); else self.useSourceSeason(number);
                        });
                    }));
                }
            } else if (related.length > 1) {
                // The seasons in their own order (season 1, 2, ...), then by year; not in the order of how well they matched.
                seasonOrder = related.slice().sort(function (x, y) {
                    return ((seasonOf(x) || 99) - (seasonOf(y) || 99)) || ((parseInt(x.year, 10) || 0) - (parseInt(y.year, 10) || 0));
                });
                addRow(seasonOrder.map(function (result) {
                    var on = result === item;
                    return chip(seasonLabel(result), '', on, function () { if (!on) self.openTitle(result, true); });
                }));
            }

            if (message) {
                body.append($('<div class="atp__note"></div>').text(message));
                if (loadingSkeleton) body.append(skeletonCards(4));
                return;
            }
            if (!item) {
                // Several matches and none is known to be the right one: they are offered as cards.
                results.forEach(function (result) {
                    var node = $('<div class="atp-ep selector"><div class="atp-ep__body"><div class="atp-ep__name"></div><div class="atp-ep__meta"></div></div></div>');
                    node.find('.atp-ep__name').text(result.title);
                    node.find('.atp-ep__meta').text(result.note || 'Обери тайтл');
                    node.on('hover:enter', function () { self.openTitle(result); });
                    if (node[0]) node[0]._atJQ = node;
                    body.append(node);
                    rows.push([node[0]]);
                });
                return;
            }
            this.episodes(current, voice, prebuilt);
        };

        var PLAY_PH = '<svg class="atp-ep__ph" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10" fill="rgba(255,255,255,.12)"></circle><path d="M9.6 7.8v8.4l7-4.2z" fill="rgba(255,255,255,.55)"></path></svg>';
        this.episodes = function (current, voice, prebuilt) {
            if (!voice) return;
            entries = prebuilt || buildVoiceEntries(voice);
            if (!(voice.episodes.length > 1)) descending = orderFor(voice, entries);
            var displayOrder = episodeOrder(entries, descending);
            function computeTarget() {
                var lastWatched = -1;
                entries.forEach(function (entry, index) { if (entry.timeline && entry.timeline.percent > 0) lastWatched = index; });
                return lastWatched < 0 ? 0 : (entries[lastWatched].timeline.percent >= WATCHED_PERCENT ? Math.min(lastWatched + 1, entries.length - 1) : lastWatched);
            }
            var target = computeTarget();

            var list = $('<div class="atp__list"><div class="atp__note">Завантажуємо серії…</div></div>');
            list.append(skeletonCards(4));
            body.append(list);
            var firstRow = rows.length, number = tmdbSeason(), episodeCards = [], watchedCards = [];
            function syncWatchedUI() {
                if (closed || current !== token || !item) return;
                watchedDirty = false;
                var hctx = episodeHashContext();
                entries.forEach(function (entry) {
                    var tl = episodeTimeline(entry.sourceEpisode, entry.info, hctx);
                    entry.timeline = tl.view;
                    entry.timelineHashes = tl.hashes;
                });
                target = computeTarget();
                watchedCards.forEach(function (paint) { paint(); });
            }
            refreshWatched = syncWatchedUI;
            function watchedMenu(index) {
                if (!Lampa.Select || !Lampa.Timeline || typeof Lampa.Timeline.update !== 'function') return;
                var entry = entries[index], watched = (entry.timeline && entry.timeline.percent || 0) >= WATCHED_PERCENT;
                var items = [{title: watched ? 'Зняти відмітку «Переглянуто»' : 'Позначити «Переглянуто»', act: watched ? 'unwatch' : 'watch'}];
                if (isTv && index > 0) {
                    items.push({title: 'Позначити серії 1–' + (entry.info.number || (index + 1)) + ' переглянутими', act: 'upto'});
                }
                Lampa.Select.show({
                    title: entry.info.label,
                    items: items,
                    onBack: function () { Lampa.Controller.toggle('content'); },
                    onSelect: function (picked) {
                        Lampa.Controller.toggle('content');
                        if (picked.act === 'watch') setEpisodeWatched(entry, true);
                        else if (picked.act === 'unwatch') setEpisodeWatched(entry, false);
                        else if (picked.act === 'upto') {
                            for (var j = 0; j <= index; j++) setEpisodeWatched(entries[j], true);
                        }
                        syncWatchedUI();
                    }
                });
            }
            function decorate(tm) {
                if (closed || current !== token) return;
                // The stills and descriptions are only used when TMDB's season is about as long as AniTube's list, so they cannot belong to another season.
                // A show picked from the list that does not share a name with the card (another drama on an anime's card) gets no stills.
                var count = tm.__count || 0, numbers = entries.map(function (e) { return e.info.number; });
                var partial = item.matched === true && numbers.length > 0 && numbers.every(function (n, i) { return n === i + 1 && !!tm[n]; });
                var fits = count && item.matched !== false && (Math.abs(count - entries.length) <= Math.max(2, Math.round(count * 0.2)) || partial);
                episodeCards.forEach(function (card) { card(fits ? tm : {}); });
            }
            function render(tm) {
                if (closed || current !== token) return;
                list.empty();
                watchedCards = [];
                episodeCards = [];
                rows.length = firstRow;
                var frag = (typeof document !== 'undefined' && document.createDocumentFragment && list[0] && list[0].appendChild) ? document.createDocumentFragment() : null;
                var metaText = [voice.label, voice.player && voice.label.indexOf(voice.player) < 0 ? voice.player : '', voice.supported === false ? 'Плеєр не підтримується' : ''].filter(Boolean).join(' · ');
                displayOrder.forEach(function (index, displayIndex) {
                    var entry = entries[index];
                    var node = $('<div class="atp-ep selector"><div class="atp-ep__img">' + PLAY_PH + '<div class="atp-ep__num"></div></div><div class="atp-ep__body"><div class="atp-ep__name"></div><div class="atp-ep__meta"></div><div class="atp-ep__date"></div><div class="atp-ep__descr"></div></div></div>');
                    var imgBox = node.find('.atp-ep__img'), titleEl = node.find('.atp-ep__name'), dateEl = node.find('.atp-ep__date'), descrEl = node.find('.atp-ep__descr');
                    var imgEl = null, barEl = null, stEl = null, picture = '', name = entry.info.label;
                    var shownName = '', shownQuality = -1, lastPercent = -1, lastTarget = false, lastClock = '';
                    function showQuality(height) {
                        var q = height || 0;
                        if (shownName === name && shownQuality === q) return;
                        shownName = name; shownQuality = q;
                        titleEl.text(name);
                        if (q) {
                            titleEl.append($('<span class="atp-q"></span>').text(' ' + q + 'p'));
                        }
                    }
                    function paintWatched() {
                        var percent = Math.min(100, (entry.timeline && entry.timeline.percent) || 0);
                        var isTarget = index === target;
                        var clock = (!isTarget || percent <= 0 || percent >= WATCHED_PERCENT) ? '' : (entry.timeline.time > 0 ? ' · ' + formatClock(entry.timeline.time) : '');
                        if (percent === lastPercent && isTarget === lastTarget && clock === lastClock) return;
                        lastPercent = percent; lastTarget = isTarget; lastClock = clock;
                        if (barEl && barEl.remove) { barEl.remove(); barEl = null; }
                        if (percent > 0 && percent < WATCHED_PERCENT) {
                            barEl = $('<div class="atp-ep__bar"><i style="width:' + percent + '%"></i></div>');
                            imgBox.append(barEl);
                        }
                        if (stEl && stEl.remove) { stEl.remove(); stEl = null; }
                        if (percent >= WATCHED_PERCENT) {
                            stEl = $('<div class="atp-ep__st atp-ep__st--ok"></div>').append(CHECK).append('<span>Переглянуто</span>');
                            node.append(stEl);
                        } else if (isTarget && percent > 0) {
                            stEl = $('<div class="atp-ep__st atp-ep__st--go"></div>').text('Продовжити' + clock);
                            node.append(stEl);
                        }
                    }
                    watchedCards.push(paintWatched);
                    episodeCards.push(function (data) {
                        var t = data[entry.info.number] || {};
                        var still = t.still_path || movie.backdrop_path || movie.poster_path;
                        if (still && picture !== still) {
                            if (!imgEl) { imgEl = $('<img loading="lazy" decoding="async">'); imgBox.append(imgEl); }
                            imgEl.attr('src', Lampa.TMDB.image('t/p/w300' + still));
                            imgBox.addClass('atp-ep__img--has');
                            picture = still;
                        }
                        var own = t.name && normalize(t.name) !== normalize(item.title) && !/^\s*(серія|серия|епізод|эпизод|episode)\s*\d+\s*$/i.test(t.name);
                        entry.title = name = own ? entry.info.label + ' · ' + t.name : entry.info.label;
                        showQuality(entry.quality);
                        dateEl.text([episodeDate(t.air_date), t.runtime ? t.runtime + ' хв' : ''].filter(Boolean).join(' · '));
                        descrEl.text(t.overview || '');
                    });
                    node.find('.atp-ep__num').text(entry.info.number || '');
                    node.find('.atp-ep__meta').text(metaText);
                    if (node[0]) {
                        node[0]._atJQ = node;
                        node[0].atEntry = entry;
                        node[0].atQuality = showQuality;
                    }
                    if (displayIndex < 8 && media(entry.url)) self.inspectQuality(entry, showQuality, current);
                    paintWatched();
                    node.on('hover:enter', function () { self.play(index); });
                    node.on('hover:long', function () { watchedMenu(index); });
                    node.on('hover:focus', function () {
                        var r = firstRow + displayIndex;
                        if (cur.r === r && cur.c === 0) return;
                        cur.r = r; cur.c = 0;
                        scheduleQuality(entry, showQuality, current, false);
                    });
                    if (frag) frag.appendChild(node[0]); else list.append(node);
                    rows.push([node[0]]);
                });
                decorate(tm);
                if (frag) list[0].appendChild(frag);
                collectionDirty = true;
                try { Lampa.Layer.update(); } catch (e) {}
                if (self.focusEpisode) {
                    self.focusEpisode = false;
                    if (!menuOpen()) focusAt(firstRow + (descending ? 0 : Math.max(0, displayOrder.indexOf(target))), 0, true);
                } else if (active() && !menuOpen()) {
                    collectionDirty = false;
                    Lampa.Controller.collectionSet(scroll.render());
                }
            }
            if (source === 'uafilms') {
                render(tmdbCache[number] || {});
                if (number && !tmdbCache[number]) loadSeason(number).then(function (tm) { if (tm.__count) decorate(tm); });
            } else loadSeason(number).then(render);
        };

        this.inspectQuality = function (entry, update, current) {
            if (!entry || entry.supported === false || entry.quality || entry.qualityQueued || (source === 'dorama' && !entry.stream)) return;
            var cached = qualityCache[entry.url];
            if (cached) { entry.quality = cached.height; if (update) update(entry.quality); return; }
            entry.qualityQueued = true;
            qualityQueue.push({entry: entry, update: update, current: current});
            pumpQuality();
        };
        // Share a manifest read between the card badge, playback and preloaded playlist entries.
        function inspectStream(entry, url, done) {
            function apply(info) {
                entry.streamInfo = info; entry.streamInfoUrl = url;
                if (info.height) entry.quality = info.height;
                done(info);
            }
            if (streamMetadata[url]) return apply(streamMetadata[url]);
            if (streamWaiting[url]) { streamWaiting[url].push(apply); return; }
            streamWaiting[url] = [apply];
            streamInfo(url, function (info) {
                streamMetadata[url] = info;
                var waiting = streamWaiting[url];
                delete streamWaiting[url];
                waiting.forEach(function (callback) { callback(info); });
            });
        }
        function playerFile(entry) {
            var native = tvPlatform() && (/^https:\/\/ashdi\.vip\//i.test(entry.stream || '') || (source === 'dorama' && !!doramaMedia(entry.stream)) || (source === 'bamboo' && bambooMedia(entry.stream)));
            var file = playbackFile(entry.stream, !moonPage(entry.url) && entry.streamInfoUrl === entry.stream ? entry.streamInfo : null, native);
            file.anitube_source_url = entry.url;
            if (native) { file.hls_type = 'native'; file.anitube_native_prepared = true; }
            return file;
        }
        function prepareStream(entry, url, done) {
            if (moonPage(entry.url)) return done();
            if (entry.streamInfo && entry.streamInfoUrl === url) return done();
            var native = tvPlatform() && (/^https:\/\/ashdi\.vip\//i.test(url) || (source === 'dorama' && !!doramaMedia(url)) || (source === 'bamboo' && bambooMedia(url)));
            var finished = false;
            var timer = setTimeout(finish, 1500);
            function finish(info) {
                if (finished) {
                    if (native && info) {
                        var work = Lampa.Player.playdata && Lampa.Player.playdata();
                        if (!closed && work && work.anitube_owner === playbackOwner && work.anitube_source_url === entry.url && !work.quality) {
                            var file = playbackFile(url, info, true);
                            if (file.quality) { work.quality = file.quality; if (Lampa.PlayerPanel && Lampa.PlayerPanel.quality) Lampa.PlayerPanel.quality(file.quality, work.url); }
                        }
                    }
                    return;
                }
                finished = true; clearTimeout(timer); done();
            }
            inspectStream(entry, url, finish);
        }
        function pumpQuality() {
            if (launching || closed) return;
            while (qualityBusy < 2 && qualityQueue.length) {
                var task = qualityQueue.shift();
                if (closed || task.current !== token) continue;
                qualityBusy++;
                (function (job) {
                    var entry = job.entry;
                    function finish(info) {
                        if (info && !info.height && entry.quality) info = {height: entry.quality, bandwidth: 0};
                        if (info) qualityCache[entry.url] = info;
                        entry.quality = info ? info.height : 0;
                        if (!closed && job.current === token && job.update && entry.quality > 0) job.update(entry.quality);
                        qualityBusy--; pumpQuality();
                    }
                    self.resolve(entry, function (url) {
                        if (closed || job.current !== token) return finish(null);
                        inspectStream(entry, url, finish);
                    }, function () { finish(null); });
                })(task);
            }
        }

        // «Пошук»: the card's own names are offered as a list (nothing has to be typed); typing a name by hand stays as the last item.
        this.ask = function () {
            var seenNames = {};
            var names = nameTiers(movie, termsFor(sourceLanguage(source)), sourceLanguage(source)).reduce(function (all, tier) { return all.concat(tier); }, []).filter(function (name) {
                var k = normalize(name);
                if (!k || seenNames[k]) return false;
                seenNames[k] = true;
                return true;
            });
            if (!names.length) return self.typeName();
            var items = names.map(function (name) {
                return {title: name, subtitle: 'Назва картки', selected: !!manual && normalize(name) === normalize(manual), value: name};
            });
            items.push({title: 'Ввести назву вручну', subtitle: 'Так, як вона написана на сайті', typed: true});
            if (manual) items.push({title: 'Скинути ручну назву', subtitle: 'Знову шукати за всіма назвами картки', reset: true});
            Lampa.Select.show({
                title: 'Пошук: обери назву',
                items: items,
                onBack: function () { Lampa.Controller.toggle('content'); },
                onSelect: function (picked) {
                    Lampa.Controller.toggle('content');
                    if (picked.typed) return self.typeName();
                    self.useName(picked.reset ? '' : picked.value);
                }
            });
        };
        this.typeName = function () {
            Lampa.Input.edit({free: true, title: 'Пошук (порожнє поле скидає ручну назву)', nosave: true, value: manual}, function (value) {
                Lampa.Controller.toggle('content');
                self.useName(String(value || '').trim());
            });
        };
        // The chosen or typed name is searched for and remembered for this source of this card.
        this.useName = function (value) {
            // An empty value clears the chosen name, so the search goes back to the card's own names.
            if (!value && !manual) return;
            if (!value) Lampa.Noty.show('Ручну назву скинуто, шукаю за назвами картки');
            var choice = saved(key), queries = Object.assign({}, choice.queries || {}), titles = Object.assign({}, choice.titles || {});
            if (value) queries[source] = value; else delete queries[source];
            titles[source] = {};
            remember(key, {queries: queries, query: '', titles: titles});
            restartSource(source);
        };

        // 1. find the title on AniTube (the card's own names, then the original ones)
        // Every source is searched with the card's names in all languages at once; the results are merged and ranked by how closely their
        // own names match the card's, and a clear winner is opened by itself. `spec`: label, fetch(query, ok, fail), strict (drop results
        // that do not resemble the card), words (also ask distinctive words), failed(xhr, why), nothing.
        this.searchMany = function (spec, requestId) {
            var scope = searchScope = {requests: []};
            function current() { return !closed && requestId === searchRequestId; }
            var flat = [], names = [], pending = 0, queued = [], seen = {}, list = [], failures = 0, lastFailure = [], completed = false;
            function addNames() {
                var tiers = manual ? [[manual]] : nameTiers(movie, termsFor(sourceLanguage(source)), sourceLanguage(source)), batch = [];
                flat = tiers.reduce(function (all, tier) { return all.concat(tier); }, []);
                for (var i = 0; i < 4; i++) [tiers[0], tiers[1]].forEach(function (tier) { if (tier && tier[i] && batch.length < 5) batch.push(tier[i]); });
                if (!manual && batch.length < 2 && tiers[2] && tiers[2][0]) batch.push(tiers[2][0]);
                if (!manual && spec.words) batch = unique(batch.concat(batch.reduce(function (all, q) { return all.concat(nameWords(q).filter(function (w) { return w.length >= 5; })); }, []))).slice(0, 8);
                var remaining = (spec.words ? 8 : 5) - names.length;
                queued = unique(batch).filter(function (name) { return names.indexOf(name) < 0; }).slice(0, remaining);
                names = names.concat(queued);
                lastQueries = names.slice();
            }
            // Scored against the card's whole names, not the shortened search queries: a long title cut to five words would match any show that shares
            // two of them ("Самый сильный в мире заступник: Страна лабиринта…" matched "На самом деле я самый сильный?").
            var year = parseInt(String(movie.release_date || movie.first_air_date || '').slice(0, 4), 10) || 0;
            function finish() {
                if (completed || !current()) return;
                completed = true;
                stopSearch();
                // Some sites list every name of a show in one title ("Доктор X / Доктор Ікс / ... / Doctor X: ..."). Each name is scored on its own, and the
                // screen shows only the one that looks most like the card's title, so the heading stays readable.
                var shown = displayName();
                list.forEach(function (r) {
                    var parts = String(r.title || '').split(/\s+\/\s+/).map(function (part) { return part.trim(); }).filter(Boolean);
                    if (parts.length < 2) return;
                    r.names = unique((r.names || []).concat(parts));
                    r.title = shortName(pickName(parts, shown));
                });
                // Whether a result is really the card's show decides if the card's TMDB stills may be used for its episodes.
                var matchCards = fullNames(movie, allTerms()).map(nameWords).filter(function (c) { return c.length; });
                list.forEach(function (r) { r.matched = titleScore(r.names || [r.title], matchCards) > 0; });
                var scored = list.map(function (r) { return {r: r, score: manual ? 1 : titleScore(r.names || [r.title], matchCards)}; });
                // A result Kodik returned for the card's own imdb/kinopoisk id is the show itself whatever its name looks like.
                scored.forEach(function (entry) { if (entry.r.sure && !manual) { entry.score = Math.max(entry.score, 12); entry.r.matched = true; } });
                // Short drama titles such as «Мо Лі» have no four-letter words; an exact full name is still a match.
                if (source === 'dorama' && !manual) {
                    var exactNames = fullNames(movie, allTerms()).map(normalize).filter(Boolean);
                    scored.forEach(function (entry) {
                        if ((entry.r.names || [entry.r.title]).some(function (name) { var n = normalize(name); return n && exactNames.indexOf(n) >= 0; })) {
                            entry.score = Math.max(entry.score, 12); entry.r.matched = true;
                        }
                    });
                }
                if (source === 'uaserials' && !manual && fullNames(movie, allTerms()).some(uaserialHasX)) {
                    scored = scored.filter(function (entry) { return (entry.r.names || [entry.r.title]).some(uaserialHasX); });
                }
                // Developer aid: window.anitube_debug = true in the console prints every candidate with its score.
                try { if (window.anitube_debug) console.log('AniTube search', source, names, scored.map(function (e) { return e.score.toFixed(1) + ' ' + e.r.title + ' [' + (e.r.names || []).join(' | ') + ']'; })); } catch (e) {}
                if (spec.strict) scored = scored.filter(function (e) { return e.score > 0; });
                scored.sort(function (x, y) {
                    return (y.score - x.score) || (Math.abs((parseInt(x.r.year, 10) || 0) - year) - Math.abs((parseInt(y.r.year, 10) || 0) - year));
                });
                if (scored.length) {
                    var top = scored[0].score, next = scored[1] ? scored[1].score : 0;
                    var clear = manual || (top >= 11 && next < top * 0.7);
                    // A fuzzy source (AniLibria) never opens one of several results by itself: the right one is picked from the list.
                    var auto = clear && (!spec.strict || scored.length === 1) && (!spec.confirm || manual);
                    // The text search of uafix also returns unrelated shows; a lone result that shares no name with the card is shown
                    // for confirmation instead of being opened (it used to open another drama's episodes on an anime's card).
                    var unsure = !!spec.verify && !manual && top <= 0;
                    return self.found(scored.map(function (e) { return e.r; }), flat, (spec.strict && !auto) || unsure, auto && scored.length > 1 ? scored[0].r : null);
                }
                if (names.length && failures === names.length) return self.empty(spec.failed(lastFailure[0], lastFailure[1]));
                if (pending > 0) return self.empty(SOURCE_NAMES[source] + ': минув час очікування відповіді.');
                self.empty(spec.nothing(manual, list.length));
            }
            function finishWhenReady() {
                if (!pending && (manual || source !== 'anitube' || !titleLookupsPending || (names.length && failures === names.length))) finish();
            }
            function send() {
                if (!current()) return;
                addNames();
                pending += queued.length;
                queued.forEach(function (query) {
                    if (!current()) return;
                    spec.fetch(query, function (items) {
                        if (completed || !current()) return;
                        (items || []).forEach(function (r) { if (!seen[r.url]) { seen[r.url] = true; list.push(r); } });
                        // A unique exact match leaves more of the deadline for loading its video options.
                        var exact = (items || []).filter(function (r) {
                            var aliases = [r.title].concat(r.names || []).concat(String(r.title || '').split(/\s+\/\s+/));
                            return aliases.some(function (name) { return normalize(name) === normalize(query); });
                        });
                        if (exact.length === 1) return finish();
                        pending--;
                        finishWhenReady();
                    }, function (xhr, why) {
                        if (completed || !current()) return;
                        failures++;
                        lastFailure = [xhr, why];
                        pending--;
                        finishWhenReady();
                    }, scope);
                });
                if (current()) finishWhenReady();
            }
            finishSearch = finish;
            refreshSearch = manual ? null : send;
            send();
        };

        function sourceSearchSpec(src) {
            var where = function (m) { return (m ? 'за запитом «' + m + '»' : 'за назвою цієї картки') + ' нічого не знайдено'; };
            var kodikIdsAsked = false;
            var specs = {
                anitube: {
                    label: 'AniTube',
                    fetch: function (q, ok, fail, scope) { fetchText('search', q, function (html) { ok(catalog(html)); }, fail, scope); },
                    failed: function (xhr, why) { return 'AniTube: не вдалося отримати результати пошуку ' + failureText(xhr, why) + '.'; },
                    nothing: function (m) { return m ? 'AniTube: за запитом «' + m + '» нічого не знайдено. Спробуй інше слово через «Пошук» угорі.'
                        : 'AniTube: за назвою цієї картки нічого не знайдено. Натисни «Пошук» угорі й обери назву зі списку або введи її так, як вона на AniTube (часто достатньо одного слова).'; }
                },
                animeon: {
                    label: 'AnimeOn',
                    fetch: function (q, ok, fail, scope) {
                        animeonApi('search', {q: q}, function (data) { ok(animeonCatalog(data)); }, fail, scope);
                    },
                    failed: function (xhr, why) { return 'AnimeOn: ' + (why || 'сервер не відповів') + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.'; },
                    nothing: function (m) { return 'AnimeOn: ' + where(m) + '. Спробуй інше слово через «Пошук» або інше джерело.'; }
                },
                uafix: {
                    label: 'UAflix', verify: true,
                    fetch: function (q, ok, fail, scope) { uafixGet('search', q, function (html) { ok(uafixCatalog(html)); }, fail, scope); },
                    failed: function (xhr, why) { return 'UAflix: не вдалося отримати результати пошуку ' + failureText(xhr, why) + '.' + boxHint(); },
                    nothing: function (m) { return 'UAflix: ' + where(m) + '. Спробуй інше слово через «Пошук» або інше джерело.'; }
                },
                uaserials: {
                    label: 'UA Serials', verify: true, strict: true, confirm: true,
                    fetch: function (q, ok, fail, scope) { uaserialGet('search', q, function (html) { ok(uaserialCatalog(html)); }, fail, scope); },
                    failed: function (xhr) { return 'UA Serials: не вдалося отримати результати пошуку' + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.'; },
                    nothing: function (m) { return 'UA Serials: ' + where(m) + '. Спробуй інше слово через «Пошук» або інше джерело.'; }
                },
                eneyida: {
                    label: 'Eneyida', verify: true, strict: true,
                    fetch: function (q, ok, fail, scope) { dleGet('eneyida', 'search', q, function (html) { ok(dleCatalog('eneyida', html)); }, fail, scope); },
                    failed: function (xhr) { return 'Eneyida: не вдалося отримати результати пошуку' + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.'; },
                    nothing: function (m) { return 'Eneyida: ' + where(m) + '. Спробуй інше слово через «Пошук» або інше джерело.'; }
                },
                klon: {
                    label: 'Klon UA', verify: true, strict: true,
                    fetch: function (q, ok, fail, scope) { dleGet('klon', 'search', q, function (html) { ok(dleCatalog('klon', html)); }, fail, scope); },
                    failed: function (xhr) { return 'Klon UA: не вдалося отримати результати пошуку' + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.'; },
                    nothing: function (m) { return 'Klon UA: ' + where(m) + '. Спробуй інше слово через «Пошук» або інше джерело.'; }
                },
                bamboo: {
                    label: 'BambooUA', verify: true, strict: true,
                    fetch: function (q, ok, fail, scope) { dleGet('bamboo', 'search', q, function (html) { ok(dleCatalog('bamboo', html)); }, fail, scope); },
                    failed: function (xhr) { return 'BambooUA: не вдалося отримати результати пошуку' + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.'; },
                    nothing: function (m) { return 'BambooUA: ' + where(m) + '. Спробуй назву із сайту через «Пошук» або інше джерело.'; }
                },
                kodik: {
                    label: 'Kodik', verify: true, strict: true,
                    // The first query also asks by the ids of the card (imdb, kinopoisk): they find the show whatever language its name is in.
                    fetch: function (q, ok, fail, scope) {
                        var calls = [{title: q, types: KODIK_TITLE_TYPES, limit: 100}];
                        if (!kodikIdsAsked) {
                            kodikIdsAsked = true;
                            kodikCardIds(movie).forEach(function (ids) { calls.push(Object.assign({limit: 100, sure: true}, ids)); });
                        }
                        var left = calls.length, rows = [], good = 0, lastError = null;
                        function done() { if (--left) return; if (good) ok(kodikApiCatalog({results: rows})); else fail(lastError); }
                        calls.forEach(function (params) {
                            var sure = !!params.sure, query = Object.assign({}, params); delete query.sure;
                            kodikRequest('api', {query: kodikQuery(query)}, function (data) {
                                good++;
                                rows = rows.concat(((data && data.results) || []).map(function (row) { return sure ? Object.assign({}, row, {sure: true}) : row; }));
                                done();
                            }, function (xhr) { lastError = xhr; done(); }, scope);
                        });
                    },
                    failed: function (xhr) { return 'Kodik: не вдалося отримати результати пошуку' + (xhr && xhr.status === 503 ? ' (у Worker немає ключа Kodik)' : xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.'; },
                    nothing: function (m) { return 'Kodik: ' + where(m) + '. Він містить лише російські назви: спробуй російську назву через «Пошук».'; }
                },
                dorama: {
                    label: 'DoramaUA', verify: true, strict: true,
                    fetch: function (q, ok, fail, scope) { doramaApi('/search?text=' + encodeURIComponent(q), function (data) { ok(doramaCatalog(data)); }, fail, scope); },
                    failed: function (xhr) { return 'DoramaUA: не вдалося отримати результати пошуку' + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.'; },
                    nothing: function (m) { return 'DoramaUA: ' + where(m) + '. Спробуй назву із сайту через «Пошук».'; }
                },
                anilibria: {
                    label: 'AniLibria', strict: true, words: true,
                    fetch: function (q, ok, fail, scope) { anilibriaCall('/app/search/releases?query=' + encodeURIComponent(q), function (data) { ok(anilibriaCatalog(data)); }, fail, scope); },
                    failed: function () { return 'AniLibria: сервер не відповів.'; },
                    nothing: function (m, raw) {
                        return 'AniLibria: ' + (m ? 'за запитом «' + m + '»' : 'цього аніме') + (raw ? ' сервер повернув ' + raw + ' результатів, жоден не схожий на цей тайтл' : ' сервер нічого не знайшов') +
                            ', схоже, його немає в каталозі AniLibria. Якщо знаєш його назву там (ромадзі чи російською), введи її через «Пошук».';
                    }
                }
            };
            return specs[src];
        }

        this.search = function () {
            var requestId = ++searchRequestId;
            var queries = manual ? [manual] : nameTiers(movie, termsFor(sourceLanguage(source)), sourceLanguage(source)).reduce(function (all, tier) { return all.concat(tier); }, []);
            lastQueries = queries;
            if (source === 'uafilms') return this.searchUafilms(queries);
            this.searchMany(sourceSearchSpec(source), requestId);
        };

        // Parallel best-quality source probing: queries allowed sources concurrently within BEST_QUALITY_BUDGET,
        // picks the source/voice with the freshest episode coverage and highest video resolution/bitrate.
        function probeBestQualitySource(order) {
            invalidateWork();
            var stopped = false, settled = false, budgetExpired = false;
            var startedAt = Date.now();
            var jobs = [], ready = [], ambiguous = [], refreshers = [];
            var savedChoice = saved(key);
            var wantedVoice = savedChoice.voice || '';
            var preferDub = preferDubOverSubs(movie, wantedVoice);
            var rankOpts = {isTv: isTv, preferDub: preferDub};

            self.draw('Шукаю найкращу якість на доступних джерелах…', true);
            self.activity.loader(false);
            self.start(true);

            function remainingBudget() {
                return Math.max(0, BEST_QUALITY_BUDGET - (Date.now() - startedAt) - 100);
            }
            function cleanupAll() {
                stopped = true;
                clearTimeout(budgetTimer);
                clearTimeout(hardTimer);
                refreshSearch = null;
                jobs.forEach(function (job) {
                    if (job.cancelExtra) { try { job.cancelExtra(); } catch (e) {} }
                    cancelRequests(job.scope);
                });
            }
            cancelQualityProbe = cleanupAll;

            function bestReady() {
                if (!ready.length) return null;
                return ready.slice().sort(function (a, b) { return compareQualityCandidates(a, b, rankOpts); })[0];
            }
            function shouldEarlyExit() {
                var best = bestReady();
                if (!best || best.height < 1080) return false;
                for (var i = 0; i < best.orderIndex; i++) {
                    if (!jobs[i] || !jobs[i].done) return false;
                }
                return true;
            }
            function allDone() {
                return jobs.every(function (job) { return job.done; });
            }
            function settle() {
                if (settled || stopped || closed) return;
                settled = true;
                cleanupAll();
                cancelQualityProbe = null;

                var winner = bestReady();
                if (winner) {
                    source = winner.source;
                    manual = manualFor(source);
                    results = winner.results || [winner.item];
                    assignSeasons(results);
                    item = winner.item;
                    seasons = winner.seasons || {};
                    season = winner.season || 0;
                    voices = winner.voices || [];
                    voiceIndex = winner.voiceIndex || 0;
                    sourceState[source] = 'ok';
                    if (attempted.indexOf(source) < 0) attempted.push(source);
                    var titles = Object.assign({}, saved(key).titles || {});
                    titles[source] = {title: item.url, name: item.title};
                    remember(key, {titles: titles});
                    if (pendingFollow && source === 'anitube') { pendingFollow = false; followAdd(movie, item); }
                    self.focusEpisode = true;
                    self.draw();
                    self.loading(false);
                    self.start(true);
                    return;
                }
                if (ambiguous.length) {
                    ambiguous.sort(function (a, b) { return a.orderIndex - b.orderIndex; });
                    var amb = ambiguous[0];
                    source = amb.source;
                    manual = manualFor(source);
                    results = amb.results;
                    assignSeasons(results);
                    item = null;
                    seasons = {};
                    season = 0;
                    voices = [];
                    voiceIndex = 0;
                    self.draw();
                    self.loading(false);
                    self.start(true);
                    return;
                }
                order.forEach(function (src) { if (attempted.indexOf(src) < 0) attempted.push(src); });
                source = order[0] || source;
                self.empty('Не вдалося знайти придатне відео на доступних джерелах.');
            }
            function onJobFinished(job) {
                if (settled || stopped || closed) return;
                job.done = true;
                if (allDone() || shouldEarlyExit() || (budgetExpired && ready.length > 0)) settle();
            }

            var budgetTimer = setTimeout(function () {
                if (settled || stopped || closed) return;
                budgetExpired = true;
                if (ready.length > 0) settle();
            }, BEST_QUALITY_BUDGET);
            var hardTimer = setTimeout(function () {
                if (!settled && !stopped && !closed) settle();
            }, SEARCH_BUDGET);

            refreshSearch = function () {
                if (settled || stopped || closed) return;
                refreshers.forEach(function (fn) { try { fn(); } catch (e) {} });
            };

            function resolveProbeEpisode(src, ep, chosenItem, job, onStream) {
                if (stopped || settled || closed) return;
                if (!ep) return onStream('', 0, null);
                if (src === 'kodik') return onStream('', 0, null);
                if (ep.stream) return inspectProbeStream(ep, ep.stream, ep.quality || 0, job, onStream);
                if (media(ep.url)) return inspectProbeStream(ep, ep.url, ep.quality || 0, job, onStream);
                function inspect(url, knownQuality, subs) {
                    if (stopped || settled || closed) return;
                    if (subs && subs.length) ep.subs = subs;
                    if (!url) return onStream('', knownQuality || 0, null);
                    ep.stream = url;
                    inspectProbeStream(ep, url, knownQuality || 0, job, onStream);
                }
                function fail() { onStream('', ep.quality || 0, null); }
                if (src === 'uafix') return uafixStream(ep.url, ep.kind, function (stream, subs) { inspect(stream, 0, subs); }, fail);
                if (src === 'dorama') return doramaStream(ep.ref, function (stream, subs) { inspect(stream, 0, subs); }, fail);
                if (src === 'animeon') return animeonStream(ep.ref, ep.subtitles, function (stream, subs) { inspect(stream, 0, subs); }, fail);
                if (src === 'uafilms' && ep.ref && ep.ref.variantObj) {
                    var v = ep.ref.variantObj;
                    if (v.page) {
                        if (moonPage(v.page)) return moonStream(v.page, function (stream, subs, q) { inspect(stream, q, subs); }, fail);
                        if (zetPage(v.page)) return zetStream(v.page, function (stream, subs) { inspect(stream, 0, subs); }, fail);
                        return ashdiStream(v.page, function (stream, subs) { inspect(stream, 0, subs); }, fail);
                    }
                    if (v.relay) return inspect(uafilmsPlayUrl(v, ep.ref.season, ep.ref.episode), 0, []);
                    return fail();
                }
                if (moonPage(ep.url)) return moonStream(ep.url, function (stream, subs, q) { inspect(stream, q, subs); }, fail);
                if (ashdiPage(ep.url)) return ashdiStream(ep.url, function (stream, subs) { inspect(stream, 0, subs); }, fail);
                fail();
            }
            function inspectProbeStream(ep, url, knownQuality, job, onStream) {
                if (stopped || settled || closed) return;
                if (moonPage(ep.url)) {
                    if (knownQuality) ep.quality = knownQuality;
                    return onStream(url, knownQuality || 0, null);
                }
                if (streamMetadata[url]) {
                    var cached = streamMetadata[url];
                    ep.streamInfo = cached;
                    ep.streamInfoUrl = url;
                    if (cached.height) ep.quality = cached.height;
                    if (ep.url) qualityCache[ep.url] = cached;
                    return onStream(url, cached.height || knownQuality || 0, cached);
                }
                streamInfo(url, function (info) {
                    if (stopped || settled || closed) return;
                    if (info && (info.height || info.bandwidth)) {
                        streamMetadata[url] = info;
                        ep.streamInfo = info;
                        ep.streamInfoUrl = url;
                        if (info.height) ep.quality = info.height;
                        if (ep.url) qualityCache[ep.url] = info;
                    }
                    onStream(url, (info && info.height) || knownQuality || 0, info || null);
                }, job.scope);
            }

            function evaluateVoices(src, orderIndex, resultsList, chosenItem, seasonsMap, seasonNum, voicesList, job) {
                if (stopped || settled || closed) return;
                var supported = [];
                (voicesList || []).forEach(function (v, idx) {
                    if (!v || v.supported === false || !v.episodes || !v.episodes.length) return;
                    var mapped = v.episodes.map(function (ep) {
                        var info = episodeInfo(ep.title, chosenItem.title);
                        var tl = episodeTimeline(ep, info);
                        return {ep: ep, info: info, timeline: tl.view};
                    });
                    var ord = episodeOrder(mapped, false).map(function (i) { return mapped[i]; });
                    var maxEp = ord.reduce(function (m, x) { return Math.max(m, (x.info && x.info.number) || 0); }, 0) || ord.length;
                    var lastWatched = -1;
                    ord.forEach(function (x, i) { if (x.timeline && x.timeline.percent > 0) lastWatched = i; });
                    var targetIdx = lastWatched < 0 ? 0 : (ord[lastWatched].timeline.percent >= WATCHED_PERCENT ? Math.min(lastWatched + 1, ord.length - 1) : lastWatched);
                    var targetWrap = ord[targetIdx] || ord[0];
                    supported.push({
                        voice: v,
                        voiceIndex: idx,
                        maxEpisode: maxEp,
                        hasTarget: !!targetWrap,
                        targetEp: targetWrap ? targetWrap.ep : null,
                        isSubs: isSubtitleLabel(v.label),
                        isRussian: !!RUSSIAN_SOURCES[src] || isRussianLabel(v.label),
                        savedVoiceMatch: !!wantedVoice && v.label === wantedVoice
                    });
                });
                if (!supported.length) {
                    sourceState[src] = 'empty';
                    return onJobFinished(job);
                }
                sourceState[src] = 'ok';
                var eligible = supported;
                if (eligible.some(function (x) { return !x.isRussian; })) {
                    eligible = eligible.filter(function (x) { return !x.isRussian; });
                }
                if (preferDub && eligible.some(function (x) { return !x.isSubs; })) {
                    eligible = eligible.filter(function (x) { return !x.isSubs; });
                }
                var maxOverall = eligible.reduce(function (m, x) { return Math.max(m, x.maxEpisode); }, 0);
                var pool = eligible.filter(function (x) { return x.maxEpisode === maxOverall; });
                if (!pool.length) pool = eligible;
                // Pick up to 3 distinct candidate voices/players to inspect (saved voice first, then distinct players/URLs).
                pool.sort(function (a, b) {
                    return ((b.savedVoiceMatch ? 1 : 0) - (a.savedVoiceMatch ? 1 : 0)) ||
                        ((a.isSubs ? 1 : 0) - (b.isSubs ? 1 : 0)) ||
                        (a.voiceIndex - b.voiceIndex);
                });
                var seenUrls = {}, toProbe = [];
                pool.forEach(function (cand) {
                    if (toProbe.length >= 3) return;
                    var u = cand.targetEp ? cand.targetEp.url : '';
                    if (u && seenUrls[u]) return;
                    if (u) seenUrls[u] = true;
                    toProbe.push(cand);
                });
                var left = toProbe.length, probed = [];
                toProbe.forEach(function (cand) {
                    resolveProbeEpisode(src, cand.targetEp, chosenItem, job, function (streamUrl, height, info) {
                        if (stopped || settled || closed) return;
                        probed.push({
                            source: src,
                            orderIndex: orderIndex,
                            results: resultsList,
                            item: chosenItem,
                            seasons: seasonsMap,
                            season: seasonNum,
                            voices: voicesList,
                            voiceIndex: cand.voiceIndex,
                            maxEpisode: cand.maxEpisode,
                            hasTarget: cand.hasTarget,
                            isSubs: cand.isSubs,
                            isRussian: cand.isRussian,
                            savedVoiceMatch: cand.savedVoiceMatch,
                            height: height || 0,
                            bandwidth: (info && info.bandwidth) || 0
                        });
                        if (--left === 0) {
                            probed.sort(function (a, b) { return compareQualityCandidates(a, b, rankOpts); });
                            ready.push(probed[0]);
                            onJobFinished(job);
                        }
                    });
                });
            }

            function loadVoicesForProbe(src, orderIndex, resultsList, chosenItem, job) {
                if (stopped || settled || closed) return;
                var scope = job.scope;
                var wantedSeason = savedChoice.season;
                function finishSeasons(seasonsMap, preferred) {
                    var numbers = Object.keys(seasonsMap || {}).map(Number).sort(function (a, b) { return a - b; });
                    if (!numbers.length) { sourceState[src] = 'empty'; return onJobFinished(job); }
                    var s = numbers.indexOf(wantedSeason) >= 0 ? wantedSeason : (preferred && numbers.indexOf(preferred) >= 0 ? preferred : numbers[0]);
                    evaluateVoices(src, orderIndex, resultsList, chosenItem, seasonsMap, s, seasonsMap[s], job);
                }
                function fail(state) {
                    if (stopped || settled || closed) return;
                    sourceState[src] = state || 'error';
                    onJobFinished(job);
                }
                if (src === 'anitube') {
                    fetchPlaylist(chosenItem.url, function (data) {
                        if (stopped || settled || closed) return;
                        if (!data || !data.success || !data.response) return fail('empty');
                        var all = sources(data.response, chosenItem.url).filter(function (v) { return !/fenix|фенікс|феникс/i.test(v.player); });
                        if (!all.length) return fail('empty');
                        var list = all.map(function (variant) {
                            var player = /ashdi/i.test(variant.player) ? 'Ashdi' : /moon/i.test(variant.player) ? 'Moon' : variant.player;
                            return {label: voiceLabel(variant), player: player, episodes: variant.episodes,
                                supported: player === 'Ashdi' || player === 'Moon' || variant.episodes.every(function (e) { return media(e.url); })};
                        });
                        evaluateVoices(src, orderIndex, resultsList, chosenItem, {}, 0, list, job);
                    }, function () { fail('error'); }, scope);
                } else if (src === 'anilibria') {
                    anilibriaCall('/anime/releases/' + encodeURIComponent(chosenItem.ref.id), function (data) {
                        if (stopped || settled || closed) return;
                        var list = anilibriaVoices(data);
                        if (!list.length) return fail('empty');
                        evaluateVoices(src, orderIndex, resultsList, chosenItem, {}, 0, list, job);
                    }, function () { fail('error'); }, scope);
                } else if (src === 'animeon') {
                    animeonLoadVoices(chosenItem.ref.id, function (data) {
                        if (stopped || settled || closed) return;
                        if (!data || !data.length) return fail('empty');
                        evaluateVoices(src, orderIndex, resultsList, chosenItem, {}, 0, data, job);
                    }, function () { fail('error'); }, scope);
                } else if (src === 'uafix') {
                    uafixGet('page', chosenItem.url, function (html) {
                        if (stopped || settled || closed) return;
                        var sMap = uafixSeasons(html, chosenItem.url);
                        var numbers = Object.keys(sMap).map(Number).sort(function (a, b) { return a - b; });
                        if (!numbers.length) {
                            if (!uafixPlayer(html)) return fail('empty');
                            sMap = {1: [{number: 0, url: chosenItem.url}]};
                            numbers = [1];
                        }
                        var s = numbers.indexOf(wantedSeason) >= 0 ? wantedSeason : numbers[0];
                        var plain = sMap[s];
                        function buildUafix(found) {
                            if (stopped || settled || closed) return;
                            var made = ['voice', 'subs'].map(function (kind) {
                                return {
                                    label: kind === 'voice' ? 'Українська озвучка' : 'Українські субтитри',
                                    episodes: plain.filter(function (episode) { var f = found && found[episode.url]; return !f || f[kind]; })
                                        .map(function (episode) { return {title: episode.number ? 'Серія ' + episode.number : 'Фільм', url: episode.url, kind: kind}; })
                                };
                            }).filter(function (v) { return v.episodes.length; });
                            if (!made.length) return fail('empty');
                            evaluateVoices(src, orderIndex, resultsList, chosenItem, sMap, s, made, job);
                        }
                        if (plain.length < 2 || plain.length > UAFIX_PROBE_MAX) return buildUafix(null);
                        uafixProbe(plain, buildUafix, scope, Math.min(1200, remainingBudget()));
                    }, function () { fail('error'); }, scope);
                } else if (src === 'uaserials') {
                    uaserialGet('page', chosenItem.url, function (html) {
                        if (stopped || settled || closed) return;
                        var iframe = String(html).match(/<iframe\b[^>]*\b(?:data-src|src)=["'](https:\/\/hdvbua\.pro\/embed\/\d+\/[a-f\d]{6,64})["']/i);
                        if (!iframe) return fail('empty');
                        uaserialGet('player', iframe[1], function (playerHtml) {
                            if (stopped || settled || closed) return;
                            finishSeasons(uaserialPlaylist(playerHtml) || {});
                        }, function () { fail('error'); }, scope);
                    }, function () { fail('error'); }, scope);
                } else if (src === 'eneyida' || src === 'klon' || src === 'bamboo') {
                    dleGet(src, 'page', chosenItem.url, function (html) {
                        if (stopped || settled || closed) return;
                        if (src === 'bamboo') {
                            var own = bambooSeasons(html);
                            if (Object.keys(own.seasons).length) return finishSeasons(own.seasons);
                            if (own.locked) return fail('empty');
                        }
                        var players = dlePlayers(html);
                        if (!players.length) return fail('empty');
                        (function tryPlayer(index) {
                            if (stopped || settled || closed) return;
                            var player = players[index];
                            if (!player) return fail('empty');
                            function next() { tryPlayer(index + 1); }
                            function accept(found) {
                                if (stopped || settled || closed) return;
                                if (Object.keys(found || {}).length) return finishSeasons(found);
                                next();
                            }
                            if (/^https:\/\/ashdi\.vip\//.test(player)) {
                                ashdiHtml(player, function (page) {
                                    if (stopped || settled || closed) return;
                                    if (ashdiMissing(page)) return next();
                                    var data = ashdiPlaylist(page);
                                    var found = data.length ? playlistSeasons(data) : {1: [{label: 'Ashdi', episodes: [{title: /\/serial\//.test(player) ? 'Серія 1' : 'Фільм', url: player, subs: []}]}]};
                                    accept(src === 'bamboo' ? bambooOwnVoices(found) : found);
                                }, next, scope);
                            } else {
                                dleGet(src, 'player', player, function (page) { accept(hdvbSeasons(page)); }, next, scope);
                            }
                        })(0);
                    }, function () { fail('error'); }, scope);
                } else if (src === 'dorama') {
                    doramaApi('/serials/' + encodeURIComponent(chosenItem.ref.slug), function (data) {
                        if (stopped || settled || closed) return;
                        if (!data || !data.serial || data.serial.slug !== chosenItem.ref.slug) return fail('empty');
                        var id = data.serial.page_player;
                        if (!/^[1-9]\d{0,7}$/.test(String(id))) return fail('empty');
                        doramaPlayerPage({id: id, ep: 1}, function (html) {
                            if (stopped || settled || closed) return;
                            var sMap = doramaSeasons(html, id, true);
                            doramaVerify(sMap, id, function () {
                                if (stopped || settled || closed) return;
                                finishSeasons(sMap);
                            }, scope, Math.min(1200, remainingBudget()));
                        }, function () { fail('error'); }, scope);
                    }, function () { fail('error'); }, scope);
                } else if (src === 'kodik') {
                    var rowsList = ((chosenItem.ref && chosenItem.ref.rows) || []).slice(0, 6), pendingRows = rowsList.length, merged = {}, preferred = 0;
                    if (!rowsList.length) return fail('empty');
                    rowsList.forEach(function (row, idx) {
                        kodikRequest('embed', {url: row.embedUrl}, function (html) {
                            if (stopped || settled || closed) return;
                            var parsed = kodikPageData(html, row.embedUrl);
                            if (idx === 0 && parsed.selected) preferred = parsed.selected;
                            Object.keys(parsed.seasons || {}).forEach(function (number) {
                                var list = merged[number] = merged[number] || [];
                                (parsed.seasons[number] || []).forEach(function (voice) {
                                    var same = list.filter(function (old) { return old.label === voice.label; })[0];
                                    if (!same) list.push(voice);
                                    else if (voice.episodes.length > same.episodes.length) list[list.indexOf(same)] = voice;
                                });
                            });
                            if (--pendingRows === 0) finishSeasons(merged, preferred);
                        }, function () {
                            if (stopped || settled || closed) return;
                            if (--pendingRows === 0) finishSeasons(merged, preferred);
                        }, scope);
                    });
                } else if (src === 'uafilms') {
                    var tmdb = chosenItem.ref.tmdb;
                    var sNums = uafilmsSeasonNumbers();
                    var s = sNums.indexOf(wantedSeason) >= 0 ? wantedSeason : sNums[0];
                    var listed = (movie.seasons || []).filter(function (x) { return x && Number(x.season_number) === s; })[0];
                    var known = isTv && Math.max(0, Math.min(2000, Number(listed && listed.episode_count) || (tmdbCache[s] && tmdbCache[s].__count) || 0));
                    var count = Math.max(1, known);
                    job.cancelExtra = uafilmsSources(tmdb, isTv ? s : 0, 1, function (found) {
                        if (stopped || settled || closed) return;
                        if (!found || !found.length) return fail('empty');
                        var sMap = {};
                        sNums.forEach(function (n) { sMap[n] = []; });
                        sMap[s] = found.map(function (variant) {
                            var eps = [];
                            for (var n = 1; n <= count; n++) {
                                eps.push({title: isTv ? 'Серія ' + n : 'Фільм', url: 'uafilms:' + tmdb + ':' + s + ':' + n + ':' + variant.key,
                                    ref: {season: isTv ? s : 0, episode: n, variant: variant.key, variantObj: variant}, subtitles: []});
                            }
                            return {label: variant.label, player: variant.player, episodes: eps};
                        });
                        evaluateVoices(src, orderIndex, resultsList, chosenItem, sMap, s, sMap[s], job);
                    }, function () { fail('error'); });
                } else {
                    fail('empty');
                }
            }

            function runSourceJob(src, orderIndex) {
                var job = {source: src, orderIndex: orderIndex, scope: {requests: []}, done: false, cancelExtra: null};
                jobs[orderIndex] = job;

                if (src === 'uafilms') {
                    if (!/^\d{1,10}$/.test(String(movie.id || '')) || uafilmsBlocked()) {
                        sourceState[src] = 'empty';
                        return onJobFinished(job);
                    }
                    var confirmed = /^uafilms:(\d{1,10})$/.exec(rememberedTitle(savedChoice, src).title || '');
                    var tmdb = confirmed ? confirmed[1] : String(movie.id);
                    var ufItem = {title: displayName() || 'UAFilms', url: 'uafilms:' + tmdb, note: 'UAFilms', ref: {tmdb: tmdb}};
                    return loadVoicesForProbe(src, orderIndex, [ufItem], ufItem, job);
                }

                // AniTube exact remembered URL shortcut
                var remembered = rememberedTitle(savedChoice, src);
                if (src === 'anitube' && /^https:\/\/anitube\.in\.ua\/\d+-[^/?#]+\.html$/.test(remembered.title || '')) {
                    var selected = {url: remembered.title, title: remembered.name || displayName(), matched: !!remembered.name && titleScore([remembered.name], fullNames(movie, []).map(nameWords).filter(function (n) { return n.length; })) > 0};
                    return loadVoicesForProbe(src, orderIndex, [selected], selected, job);
                }

                var spec = sourceSearchSpec(src);
                if (!spec) { sourceState[src] = 'empty'; return onJobFinished(job); }

                var flat = [], names = [], pending = 0, queued = [], seen = {}, list = [], failures = 0, completed = false;
                var year = parseInt(String(movie.release_date || movie.first_air_date || '').slice(0, 4), 10) || 0;
                function addNames() {
                    var tiers = nameTiers(movie, termsFor(sourceLanguage(src)), sourceLanguage(src)), batch = [];
                    flat = tiers.reduce(function (all, tier) { return all.concat(tier); }, []);
                    for (var i = 0; i < 4; i++) [tiers[0], tiers[1]].forEach(function (tier) { if (tier && tier[i] && batch.length < 5) batch.push(tier[i]); });
                    if (batch.length < 2 && tiers[2] && tiers[2][0]) batch.push(tiers[2][0]);
                    if (spec.words) batch = unique(batch.concat(batch.reduce(function (all, q) { return all.concat(nameWords(q).filter(function (w) { return w.length >= 5; })); }, []))).slice(0, 8);
                    var remaining = (spec.words ? 8 : 5) - names.length;
                    queued = unique(batch).filter(function (name) { return names.indexOf(name) < 0; }).slice(0, remaining);
                    names = names.concat(queued);
                }
                function finishSearchJob() {
                    if (completed || stopped || settled || closed) return;
                    completed = true;
                    var shown = displayName();
                    list.forEach(function (r) {
                        var parts = String(r.title || '').split(/\s+\/\s+/).map(function (part) { return part.trim(); }).filter(Boolean);
                        if (parts.length < 2) return;
                        r.names = unique((r.names || []).concat(parts));
                        r.title = shortName(pickName(parts, shown));
                    });
                    var targets = fullNames(movie, allTerms()).map(nameWords).filter(function (n) { return n.length; });
                    var exactNames = fullNames(movie, allTerms()).map(normalize).filter(Boolean);
                    var scored = list.map(function (r) {
                        var score = titleScore(r.names || [r.title], targets);
                        if (r.sure) score = Math.max(score, 12);
                        r.matched = score > 0;
                        return {r: r, score: score};
                    });
                    if (src === 'dorama') {
                        scored.forEach(function (entry) {
                            if ((entry.r.names || [entry.r.title]).some(function (name) { var n = normalize(name); return n && exactNames.indexOf(n) >= 0; })) {
                                entry.score = Math.max(entry.score, 12); entry.r.matched = true;
                            }
                        });
                    }
                    if (src === 'uaserials' && fullNames(movie, allTerms()).some(uaserialHasX)) {
                        scored = scored.filter(function (entry) { return (entry.r.names || [entry.r.title]).some(uaserialHasX); });
                    }
                    if (spec.strict) scored = scored.filter(function (e) { return e.score > 0; });
                    scored.sort(function (x, y) {
                        return (y.score - x.score) || (Math.abs((parseInt(x.r.year, 10) || 0) - year) - Math.abs((parseInt(y.r.year, 10) || 0) - year));
                    });
                    if (!scored.length) {
                        sourceState[src] = (names.length && failures === names.length) ? 'error' : 'empty';
                        return onJobFinished(job);
                    }
                    var top = scored[0].score, next = scored[1] ? scored[1].score : 0;
                    var clear = top >= 11 && next < top * 0.7;
                    var auto = clear && (!spec.strict || scored.length === 1) && !spec.confirm;
                    var unsure = !!spec.verify && top <= 0;
                    var foundList = scored.map(function (e) { return e.r; });
                    var confirm = (spec.strict && !auto) || unsure;
                    var pick = auto && scored.length > 1 ? scored[0].r : null;
                    assignSeasons(foundList);
                    var wanted = remembered.title;
                    var chosen = foundList.filter(function (r) { return r.url === wanted; })[0];
                    if (!chosen && foundList.length === 1 && !confirm) chosen = foundList[0];
                    if (!chosen && pick) chosen = pick;
                    if (!chosen) {
                        var exact = foundList.filter(function (r) { return flat.some(function (q) { return normalize(q) === normalize(r.title); }); });
                        if (exact.length === 1) chosen = exact[0];
                    }
                    if (chosen) {
                        loadVoicesForProbe(src, orderIndex, foundList, chosen, job);
                    } else {
                        ambiguous.push({source: src, orderIndex: orderIndex, results: foundList});
                        onJobFinished(job);
                    }
                }
                function finishWhenReady() {
                    if (!pending && (src !== 'anitube' || !titleLookupsPending || (names.length && failures === names.length))) finishSearchJob();
                }
                function send() {
                    if (completed || stopped || settled || closed) return;
                    addNames();
                    pending += queued.length;
                    queued.forEach(function (query) {
                        if (completed || stopped || settled || closed) return;
                        spec.fetch(query, function (items) {
                            if (completed || stopped || settled || closed) return;
                            (items || []).forEach(function (r) { if (!seen[r.url]) { seen[r.url] = true; list.push(r); } });
                            var exact = (items || []).filter(function (r) {
                                var aliases = [r.title].concat(r.names || []).concat(String(r.title || '').split(/\s+\/\s+/));
                                return aliases.some(function (name) { return normalize(name) === normalize(query); });
                            });
                            if (exact.length === 1) return finishSearchJob();
                            pending--;
                            finishWhenReady();
                        }, function () {
                            if (completed || stopped || settled || closed) return;
                            failures++;
                            pending--;
                            finishWhenReady();
                        }, job.scope);
                    });
                    if (!completed && !stopped && !settled && !closed) finishWhenReady();
                }
                refreshers.push(send);
                send();
            }

            order.forEach(function (src, index) { runSourceJob(src, index); });
        }

        // Picking another source starts the search again from the card's own names.
        this.switchSource = function (name) {
            if (SOURCE_NAMES[name] && sourceAllowed(name)) restartSource(name);
        };

        function fallback(message) {
            markSourceChecked();
            if (!autoSourceSwitchEnabled()) return false;
            var order = sourceOrderFor(movie);
            var next = order.filter(function (name) { return attempted.indexOf(name) < 0; })[0];
            if (!next) return false;
            if (window.anitube_debug) console.log('ДубльUA:', message, '→', SOURCE_NAMES[next]);
            restartSource(next);
            return true;
        }
        this.empty = function (message) {
            if (source) sourceState[source] = /нічого|немає/i.test(String(message || '')) ? 'empty' : 'error';
            var failed = attemptTimer !== null;
            if (failed && fallback(message)) return;
            if (failed) invalidateWork();
            playbackMessage = '';
            if (/нічого/.test(message) && !manual && lastQueries.length) {
                message += ' Шукали: ' + lastQueries.slice(0, 3).map(function (q) { return '«' + q + '»'; }).join(', ') + ' та ще ' + Math.max(0, lastQueries.length - 3) + ' назв.';
            }
            var others = sourceOrderFor(movie).filter(function (name) { return name !== source; }).map(function (name) { return SOURCE_NAMES[name]; });
            if (failed && autoSourceSwitchEnabled()) message = 'Не вдалося знайти придатне відео на доступних джерелах. ' + message;
            if (others.length) message += ' Можна вручну спробувати відповідні джерела: ' + others.join(', ') + ' — чип «Джерело».';
            this.draw(message);
            this.loading(false);
            this.start(true);
        };

        this.found = function (found, queries, confirm, pick) {
            results = found;
            assignSeasons(results);
            var wanted = rememberedTitle(saved(key), source).title;
            var chosen = found.filter(function (r) { return r.url === wanted; })[0];
            if (!chosen && found.length === 1 && !confirm) chosen = found[0];
            if (!chosen && pick) chosen = pick;
            if (!chosen) {
                var exact = found.filter(function (r) { return queries.some(function (q) { return normalize(q) === normalize(r.title); }); });
                if (exact.length === 1) chosen = exact[0];
            }
            if (chosen) this.openTitle(chosen);
            else {
                this.draw();
                this.loading(false);
                this.start(true);
            }
        };

        // 2. load the playlist and keep only Ashdi, the one player that gives a direct stream
        // Every open of a title takes a new number; an answer that arrives for an older number is dropped, so a slow reply for one title can
        // never fill the page of another one.
        this.openTitle = function (selectedTitle, keepFocusOnSeasons) {
            if (attemptTimer === null) beginAttempt();
            if (cancelUafilms) { cancelUafilms(); cancelUafilms = null; }
            if (cancelPlay) { cancelPlay(); cancelPlay = null; }
            refreshEpisodes = null;
            playSeq++; launching = false;
            item = selectedTitle;
            playbackMessage = '';
            voices = []; seasons = {}; season = 0;
            var mine = ++openSeq;
            var titles = Object.assign({}, saved(key).titles || {});
            titles[source] = {title: item.url, name: item.title};
            remember(key, {titles: titles});
            this.loading(true);
            if (source === 'uafix') return this.openUafix();
            if (source === 'animeon') return this.openAnimeon();
            if (source === 'kodik') return this.openKodik();
            if (source === 'dorama') return this.openDorama();
            if (source === 'uafilms') return this.openUafilms();
            if (source === 'uaserials') return this.openUaserials();
            if (source === 'eneyida' || source === 'klon' || source === 'bamboo') return this.openDle(source);
            if (source === 'anilibria') return this.openAnilibria();
            fetchPlaylist(item.url, function (data) {
                if (closed || mine !== openSeq) return;
                // On a dead end the chips stay usable, so another search result can be picked.
                voices = [];
                if (!data || !data.success || !data.response) return self.empty('AniTube: сайт не повернув список серій.');
                var all = sources(data.response, item.url);
                if (!all.length) return self.empty('AniTube: не вдалося розібрати список серій.');
                all = all.filter(function (variant) { return !/fenix|фенікс|феникс/i.test(variant.player); });
                if (!all.length) return self.empty('AniTube: для цього тайтлу є лише плеєр Fenix, а він не працює.');
                voices = all.map(function (variant) {
                    var player = /ashdi/i.test(variant.player) ? 'Ashdi' : /moon/i.test(variant.player) ? 'Moon' : variant.player;
                    return {label: voiceLabel(variant), player: player, episodes: variant.episodes,
                        supported: player === 'Ashdi' || player === 'Moon' || variant.episodes.every(function (e) { return media(e.url); })};
                });
                var firstAshdi = voices.filter(function (v) { return v.supported && v.player === 'Ashdi'; })[0];
                var firstWorking = firstAshdi || voices.filter(function (v) { return v.supported; })[0];
                if (!firstWorking) return self.empty('AniTube: немає серій із підтримуваним плеєром.');
                var wantedVoice = saved(key).voice;
                voiceIndex = voices.some(function (v) { return v.label === wantedVoice && v.supported; }) ? voiceFor(wantedVoice) : -1;
                if (voiceIndex < 0 && firstWorking) voiceIndex = voiceFor(firstWorking.label);
                if (voiceIndex < 0) voiceIndex = 0;
                if (pendingFollow) { pendingFollow = false; followAdd(movie, item); }
                self.focusEpisode = !keepFocusOnSeasons;
                self.draw();
                self.loading(false);
                self.start(true);
                if (keepFocusOnSeasons) focusAt(1, Math.max(0, seasonOrder.indexOf(item)));
            }, function (xhr, why) {
                if (!closed && mine === openSeq) self.empty('AniTube: не вдалося отримати список серій ' + failureText(xhr, why) + '.');
            }, sourceScope);
        };

        this.openAnilibria = function () {
            var mine = openSeq;
            anilibriaCall('/anime/releases/' + encodeURIComponent(item.ref.id), function (data) {
                if (closed || mine !== openSeq) return;
                voices = anilibriaVoices(data);
                if (!voices.length) return self.empty('AniLibria: у цьому релізі немає серій для перегляду.');
                voiceIndex = 0;
                self.focusEpisode = true;
                self.draw();
                self.loading(false);
                self.start(true);
            }, function (xhr) {
                if (!closed && mine === openSeq) self.empty('AniLibria: не вдалося отримати список серій' + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.');
            }, sourceScope);
        };

        this.useSourceSeason = function (number, fresh) {
            season = number;
            voices = seasons[number];
            var wantedVoice = saved(key).voice;
            voiceIndex = 0;
            voices.forEach(function (voice, index) { if (voice.label === wantedVoice) voiceIndex = index; });
            this.focusEpisode = !!fresh;
            this.draw();
            this.loading(false);
            this.start(true);
            if (!fresh) focusAt(1, Math.max(0, Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; }).indexOf(number)));
        };

        // UAFilms knows the card only by its TMDB number, so there is nothing to search by name: one result, the card itself.
        this.searchUafilms = function (queries) {
            if (!/^\d{1,10}$/.test(String(movie.id || ''))) {
                return self.empty('UAFilms: у картки немає номера TMDB. Спробуй інше джерело.');
            }
            // A name typed by hand is looked up in the catalogue's own search; otherwise the card's TMDB number is used, or the number the
            // viewer confirmed for this card earlier (the same show can sit under another number there).
            if (manual) return this.uafilmsAlternatives('', true);
            var confirmed = /^uafilms:(\d{1,10})$/.exec(rememberedTitle(saved(key), source).title || '');
            var tmdb = confirmed ? confirmed[1] : String(movie.id);
            self.found([{title: displayName() || 'UAFilms', url: 'uafilms:' + tmdb, note: 'UAFilms', ref: {tmdb: tmdb}}], queries);
        };
        // The card's number has no players in the catalogue: look for the same show there by everything its records carry (names, year, kind,
        // language, genres) and offer the likely ones for confirmation instead of opening one of them by itself.
        this.uafilmsAlternatives = function (message, typed) {
            var requestId = ++searchRequestId, scope = searchScope = {requests: []}, pending = 0, results = [], failure = '';
            function current() { return !closed && requestId === searchRequestId; }
            var names = typed ? [manual] : nameTiers(movie, termsFor(sourceLanguage(source)), sourceLanguage(source)).reduce(function (all, tier) { return all.concat(tier); }, []).slice(0, 4);
            lastQueries = names.slice();
            var blocked = uafilmsBlocked();
            function finish() {
                if (!current()) return;
                stopSearch();
                var similar = uafilmsSimilar(movie, results, allTerms(), typed);
                if (!similar.length) {
                    var base = typed ? 'UAFilms: за запитом «' + manual + '» нічого не знайдено.' : (message ? 'UAFilms: ' + message + '.' : 'UAFilms: нічого не знайдено.');
                    return self.empty(base + (failure ? ' Пошук каталогу не відповів (' + failure + ').' : typed ? '' : ' Схожих тайтлів у каталозі за назвою, роком і жанрами теж нема.'));
                }
                self.found(similar.map(function (c) {
                    return {title: c.title, url: 'uafilms:' + c.id, year: c.year, names: [c.title, c.original],
                        note: [c.year, c.original && c.original !== c.title ? c.original : '', c.tv ? 'серіал' : 'фільм', 'збіг ' + Math.max(1, Math.min(99, c.score)) + '% (' + c.why.join(', ') + ')'].filter(Boolean).join(' · '),
                        ref: {tmdb: c.id}};
                }), names, true);
            }
            if (!names.length || blocked) { failure = blocked; return finish(); }
            pending = names.length;
            names.forEach(function (name) {
                ajaxScoped({url: UAFILMS + '/search?q=' + encodeURIComponent(name), dataType: 'json', timeout: 8000, cache: false,
                    success: function (data) {
                        if (!current()) return;
                        results = results.concat(data && Array.isArray(data.results) ? data.results : []);
                        if (!--pending) finish();
                    }, error: function (xhr) {
                        if (!current()) return;
                        failure = uafilmsError(xhr, 'пошук').why;
                        if (!--pending) finish();
                    }}, scope);
            });
        };
        function uafilmsSeasonNumbers() {
            if (!isTv) return [1];
            var listed = (movie.seasons || []).filter(function (s) { return s && s.season_number > 0 && s.episode_count > 0; }).map(function (s) { return s.season_number; });
            if (listed.length) return listed.sort(function (a, b) { return a - b; });
            var count = Math.max(1, parseInt(movie.number_of_seasons, 10) || 1);
            return Array.from({length: Math.min(count, 60)}, function (v, i) { return i + 1; });
        }
        this.openUafilms = function () {
            seasons = {};
            uafilmsSeasonNumbers().forEach(function (number) { seasons[number] = []; });
            var numbers = Object.keys(seasons).map(Number);
            var wanted = saved(key).season;
            this.useUafilmsSeason(numbers.indexOf(wanted) >= 0 ? wanted : numbers[0], true);
        };
        // The voices of a season are the players of its first episode; every episode is then asked for the same voice when it is played.
        this.useUafilmsSeason = function (number, fresh) {
            if (!fresh) {
                invalidateWork();
                beginAttempt();
                searchScreen();
            }
            var mine = openSeq, tmdb = item.ref.tmdb, cancelSources, countRequest, canceled = false;
            var listed = (movie.seasons || []).filter(function (s) { return s && Number(s.season_number) === number; })[0];
            var known = isTv && Math.max(0, Math.min(2000, Number(listed && listed.episode_count) || (tmdbCache[number] && tmdbCache[number].__count) || 0));
            var count = Math.max(1, known), variants;
            function current() { return !closed && !canceled && mine === openSeq; }
            function build() {
                seasons[number] = variants.map(function (variant) {
                    var episodes = [];
                    for (var n = 1; n <= count; n++) episodes.push({title: isTv ? 'Серія ' + n : 'Фільм', url: 'uafilms:' + tmdb + ':' + number + ':' + n + ':' + variant.key,
                        ref: {season: isTv ? number : 0, episode: n, variant: variant.key}, subtitles: []});
                    return {label: variant.label, player: variant.player, episodes: episodes};
                });
            }
            function expand(total) {
                if (!current() || total <= count) return;
                count = Math.min(total, 2000);
                refreshEpisodes = function () {
                    if (!current() || !active() || menuOpen() || launching) return;
                    refreshEpisodes = null;
                    var focused = rows[cur.r] && rows[cur.r][cur.c];
                    var entry = focused && focused.atEntry, label = focused && $(focused).find('.atp-chip__l').text();
                    build();
                    voices = seasons[number];
                    self.draw();
                    var at = {r: cur.r, c: cur.c};
                    rows.some(function (row, r) {
                        return row.some(function (el, c) {
                            if (entry ? el.atEntry && el.atEntry.url === entry.url : label && $(el).find('.atp-chip__l').text() === label) {
                                at = {r: r, c: c};
                                return true;
                            }
                        });
                    });
                    focusAt(at.r, at.c);
                };
                refreshEpisodes();
            }
            cancelUafilms = function () {
                canceled = true;
                if (typeof cancelSources === 'function') cancelSources();
                if (countRequest && countRequest.abort) countRequest.abort();
            };
            cancelSources = uafilmsSources(tmdb, isTv ? number : 0, 1, function (found) {
                if (!current()) return;
                if (!found.length) {
                    // Only the card's own number is replaced by a search; a number the viewer confirmed (or a typed name) is not searched again.
                    if (tmdb === String(movie.id) && !manual) return self.uafilmsAlternatives('для цієї картки немає озвучень');
                    return self.empty('UAFilms: для цієї картки немає озвучень.');
                }
                variants = found;
                var cached = tmdbCache[number];
                count = Math.min(2000, Math.max(count, cached && cached.__count || 0));
                build();
                self.useSourceSeason(number, fresh);
                if (!isTv || known) return;
                loadSeason(number, function (episodes) { expand(episodes.__count || 0); }).then(function (episodes) {
                    if (!current() || episodes.__count || count > 1 || uafilmsBlocked()) return;
                    countRequest = $.ajax({url: UAFILMS + '/season?id=' + encodeURIComponent(tmdb) + '&season=' + number, dataType: 'json', timeout: 5000,
                        success: function (data) { expand(data && Array.isArray(data.episodes) ? data.episodes.length : 0); },
                        error: function (xhr) { if (current()) uafilmsError(xhr, 'кількість серій'); }});
                });
            }, function (why) { if (current()) self.empty('UAFilms: ' + why + '.'); });
            if (!current() && typeof cancelSources === 'function') cancelSources();
        };

        // Eneyida / Klon UA / BambooUA: tries every supported player on the title page in order (Ashdi before HDVB).
        this.openDle = function (site) {
            var mine = openSeq, label = DLE_SITES[site].name;
            function show(found) {
                if (closed || mine !== openSeq) return;
                seasons = found || {};
                var numbers = Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; });
                if (!numbers.length) return self.empty(label + ': не вдалося прочитати список серій плеєра.');
                var wanted = saved(key).season;
                self.useSourceSeason(numbers.indexOf(wanted) >= 0 ? wanted : numbers[0], true);
            }
            function failed(why) { if (!closed && mine === openSeq) self.empty(label + ': не вдалося прочитати плеєр (' + why + ').'); }
            dleGet(site, 'page', item.url, function (html) {
                if (closed || mine !== openSeq) return;
                if (site === 'bamboo') {
                    var own = bambooSeasons(html);
                    if (Object.keys(own.seasons).length) return show(own.seasons);
                    if (own.locked) return self.empty(label + ': усі наявні серії цього тайтлу доступні лише підписникам сайту.');
                }
                var players = dlePlayers(html), lastError = '';
                if (!players.length) return self.empty(label + ': на сторінці немає плеєра, який можна відкрити.');
                (function tryPlayer(index) {
                    if (closed || mine !== openSeq) return;
                    var player = players[index];
                    if (!player) return lastError ? failed(lastError) : self.empty(label + ': не вдалося прочитати список серій плеєра.');
                    function next(why) { if (why) lastError = why; tryPlayer(index + 1); }
                    function accept(found) {
                        if (closed || mine !== openSeq) return;
                        if (Object.keys(found || {}).length) return show(found);
                        next('');
                    }
                    if (/^https:\/\/ashdi\.vip\//.test(player)) {
                        ashdiHtml(player, function (page) {
                            if (closed || mine !== openSeq) return;
                            if (ashdiMissing(page)) return next('Ashdi більше не має цього файлу');
                            var data = ashdiPlaylist(page);
                            var found = data.length ? playlistSeasons(data) : {1: [{label: 'Ashdi', episodes: [{title: /\/serial\//.test(player) ? 'Серія 1' : 'Фільм', url: player, subs: []}]}]};
                            accept(site === 'bamboo' ? bambooOwnVoices(found) : found);
                        }, function (why) { next(reason(why)); }, sourceScope);
                    } else {
                        dleGet(site, 'player', player, function (page) { accept(hdvbSeasons(page)); }, function (xhr) { next(xhr && xhr.status ? 'HTTP ' + xhr.status : 'немає відповіді'); }, sourceScope);
                    }
                })(0);
            }, function (xhr) {
                if (!closed && mine === openSeq) self.empty(label + ': не вдалося відкрити сторінку тайтлу' + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.');
            }, sourceScope);
        };

        // The voices of a Kodik title come from the public player page of each API row (the best rows first, at most six); the page lists the
        // seasons and episodes with the one-time fields the stream request needs. The stream itself stays direct from Kodik's CDN.
        this.openKodik = function () {
            var mine = openSeq, rows = ((item.ref && item.ref.rows) || []).slice(0, 6), pending = rows.length, merged = {}, preferred = 0, last = '';
            if (!rows.length) return self.empty('Kodik: у результаті пошуку немає озвучень серіалу.');
            function settle() {
                if (closed || mine !== openSeq || --pending) return;
                var numbers = Object.keys(merged).map(Number).sort(function (a, b) { return a - b; });
                if (!numbers.length) {
                    var android = Lampa.Platform && Lampa.Platform.is && Lampa.Platform.is('android');
                    var note = /HTTP 404/.test(last) && !android ? ' (потрібне оновлення Worker)' : '';
                    return self.empty('Kodik: не вдалося прочитати плеєр' + (last ? ' (' + last + ')' : '') + note + '.');
                }
                seasons = merged;
                var wanted = saved(key).season;
                self.useSourceSeason(numbers.indexOf(wanted) >= 0 ? wanted : (numbers.indexOf(preferred) >= 0 ? preferred : numbers[0]), true);
            }
            rows.forEach(function (row, index) {
                kodikRequest('embed', {url: row.embedUrl}, function (html) {
                    if (closed || mine !== openSeq) return;
                    var parsed = kodikPageData(html, row.embedUrl);
                    if (!Object.keys(parsed.seasons || {}).length) last = 'Kodik не повернув список серій';
                    if (index === 0 && parsed.selected) preferred = parsed.selected;
                    // The same voice may be listed by several pages: it is kept once per season, with the longer episode list.
                    Object.keys(parsed.seasons || {}).forEach(function (number) {
                        var list = merged[number] = merged[number] || [];
                        (parsed.seasons[number] || []).forEach(function (voice) {
                            var same = list.filter(function (old) { return old.label === voice.label; })[0];
                            if (!same) list.push(voice);
                            else if (voice.episodes.length > same.episodes.length) list[list.indexOf(same)] = voice;
                        });
                    });
                    settle();
                }, function (xhr) { last = xhr && xhr.status ? 'HTTP ' + xhr.status : 'немає відповіді Kodik'; settle(); }, sourceScope);
            });
        };

        this.openUaserials = function () {
            var mine = openSeq;
            uaserialGet('page', item.url, function (html) {
                if (closed || mine !== openSeq) return;
                var iframe = String(html).match(/<iframe\b[^>]*\b(?:data-src|src)=["'](https:\/\/hdvbua\.pro\/embed\/\d+\/[a-f\d]{6,64})["']/i);
                if (!iframe) return self.empty('UA Serials: на сторінці не знайдено підтримуваного плеєра.');
                uaserialGet('player', iframe[1], function (playerHtml) {
                    if (closed || mine !== openSeq) return;
                    seasons = uaserialPlaylist(playerHtml) || {};
                    var numbers = Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; });
                    if (!numbers.length) return self.empty('UA Serials: не вдалося прочитати список серій плеєра.');
                    var wanted = saved(key).season;
                    self.useSourceSeason(numbers.indexOf(wanted) >= 0 ? wanted : numbers[0], true);
                }, function (xhr) {
                    if (!closed && mine === openSeq) self.empty('UA Serials: не вдалося прочитати плеєр' + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.');
                }, sourceScope);
            }, function (xhr) {
                if (!closed && mine === openSeq) self.empty('UA Serials: не вдалося відкрити сторінку тайтлу' + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.');
            }, sourceScope);
        };

        this.openDorama = function () {
            var mine = openSeq;
            doramaApi('/serials/' + encodeURIComponent(item.ref.slug), function (data) {
                if (closed || mine !== openSeq || source !== 'dorama') return;
                if (!data || !data.serial || data.serial.slug !== item.ref.slug) return self.empty('DoramaUA повернув інший тайтл. Спробуй повторити пошук.');
                var id = data && data.serial && data.serial.page_player;
                if (!/^[1-9]\d{0,7}$/.test(String(id))) return self.empty('DoramaUA: у цього тайтлу немає плеєра.');
                doramaPlayerPage({id: id, ep: 1}, function (html) {
                    if (closed || mine !== openSeq || source !== 'dorama') return;
                    seasons = doramaSeasons(html, id, true);
                    doramaVerify(seasons, id, function () {
                        if (closed || mine !== openSeq || source !== 'dorama') return;
                        var numbers = Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; });
                        if (!numbers.length) return self.empty('DoramaUA: не знайдено доступних українських озвучень чи субтитрів у списку плеєра.');
                        var wanted = saved(key).season;
                        self.useSourceSeason(numbers.indexOf(wanted) >= 0 ? wanted : numbers[0], true);
                    }, sourceScope, optionalProbeBudget());
                }, function (why) {
                    if (!closed && mine === openSeq && source === 'dorama') self.empty('DoramaUA: не вдалося отримати список серій (' + why + ').');
                }, sourceScope);
            }, function (xhr) {
                if (!closed && mine === openSeq && source === 'dorama') self.empty('DoramaUA: не вдалося отримати дані тайтлу' + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.');
            }, sourceScope);
        };

        // One AnimeOn season: its Ashdi voices become the voices of the screen, in the order the server lists them.
        this.openAnimeon = function () {
            var mine = openSeq;
            animeonLoadVoices(item.ref.id, function (data) {
                if (closed || mine !== openSeq) return;
                voices = data;
                if (!voices.length) return self.empty('AnimeOn: для цього тайтлу немає озвучень з плеєром Ashdi.');
                var wantedVoice = saved(key).voice;
                voiceIndex = 0;
                voices.forEach(function (voice, index) { if (voice.label === wantedVoice) voiceIndex = index; });
                self.focusEpisode = true;
                self.draw();
                self.loading(false);
                self.start(true);
            }, function (xhr, why) {
                if (!closed && mine === openSeq) self.empty('AnimeOn: ' + (why || 'не вдалося отримати список серій') + (xhr && xhr.status ? ' (HTTP ' + xhr.status + ')' : '') + '.');
            }, sourceScope);
        };

        // The show page of uafix lists every season; the episodes of one season become the single "voice" of the screen.
        this.openUafix = function () {
            var mine = openSeq;
            uafixGet('page', item.url, function (html) {
                if (closed || mine !== openSeq) return;
                seasons = uafixSeasons(html, item.url);
                var numbers = Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; });
                if (!numbers.length) {
                    // A film has no episode pages: the show page carries the player itself.
                    if (!uafixPlayer(html)) return self.empty('UAflix: на сторінці немає ні серій, ні плеєра.');
                    seasons = {1: [{number: 0, url: item.url}]};
                    numbers = [1];
                }
                var wanted = saved(key).season;
                self.useSeason(numbers.indexOf(wanted) >= 0 ? wanted : numbers[0], true);
            }, function (xhr, why) {
                if (!closed && mine === openSeq) self.empty('UAflix: не вдалося отримати список серій ' + failureText(xhr, why) + '.' + boxHint());
            }, sourceScope);
        };
        this.useSeason = function (number, fresh) {
            if (!fresh) {
                invalidateWork();
                sourceScope = {requests: []};
            }
            season = number;
            var plain = seasons[number], mine = openSeq;
            function build(found) {
                if (closed || mine !== openSeq || season !== number) return;
                // Only episodes that really have the voice-over / the subtitles are listed; a failed check keeps the episode.
                var made = ['voice', 'subs'].map(function (kind) {
                    return {
                        label: kind === 'voice' ? 'Українська озвучка' : 'Українські субтитри',
                        episodes: plain.filter(function (episode) { var f = found && found[episode.url]; return !f || f[kind]; })
                            .map(function (episode) { return {title: episode.number ? 'Серія ' + episode.number : 'Фільм', url: episode.url, kind: kind}; })
                    };
                });
                voices = made.filter(function (voice) { return voice.episodes.length; });
                if (!voices.length) return self.empty('UAflix: у цьому сезоні немає доступних серій.');
                var wantedVoice = saved(key).voice;
                voiceIndex = 0;
                voices.forEach(function (voice, index) { if (voice.label === wantedVoice) voiceIndex = index; });
                self.focusEpisode = !!fresh;
                self.draw();
                self.loading(false);
                self.start(true);
                if (!fresh) focusAt(1, Math.max(0, Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; }).indexOf(number)));
            }
            // The show page lists every episode the site has a page for, but a voice-over often exists for fewer of them than the subtitles.
            if (plain.length < 2 || plain.length > UAFIX_PROBE_MAX) return build(null);
            this.loading(true);
            uafixProbe(plain, build, sourceScope, optionalProbeBudget());
        };

        function probeHlsRelay(url, onOk, onFail) {
            return $.ajax({url: url, dataType: 'text', timeout: 10000, cache: false, success: function (text) {
                text = String(text || '');
                if (!/^\s*#EXTM3U/.test(text) || /#EXT-X-ERROR/.test(text)) return onFail();
                onOk();
            }, error: onFail});
        }
        // A UAFilms episode is asked for its players when it is played; the page of the same voice is then read like any other.
        // When the hosting does not answer (Ashdi's players gave HTTP 502 for everyone on 26.11), the same episode is taken the way the catalogue's own
        // client plays it: its relay of this player, then the same voice on another player. Each relay playlist is checked before it is handed over.
        function uafilmsStream(entry, success, failure) {
            var stopped = false, check = null, cancel;
            cancel = uafilmsSources(item.ref.tmdb, entry.ref.season, entry.ref.episode, function (variants) {
                if (stopped) return;
                var variant = variants.filter(function (v) { return v.key === entry.ref.variant; })[0];
                if (!variant) return failure('у цієї серії немає озвучення «' + entry.ref.variant.split('|')[1] + '»: обери інше в чипі «Озвучення»');
                var studio = variant.key.slice(variant.key.indexOf('|') + 1), tried = [];
                function done(stream, subtitles) { entry.subtitles = subtitles || []; success(entry.stream = stream); }
                function next(list, why) {
                    if (stopped) return;
                    var candidate = list.shift();
                    if (!candidate) return failure(why + (tried.length ? '; через каталог (' + tried.join(', ') + ') теж не вдалося' : ''));
                    tried.push(candidate.player);
                    var url = uafilmsPlayUrl(candidate, entry.ref.season, entry.ref.episode);
                    check = probeHlsRelay(url, function () {
                        if (stopped) return;
                        if (candidate !== variant) { try { Lampa.Noty.show('UAFilms: «' + variant.label + '» не відповідає, граю «' + candidate.label + '»'); } catch (e) {} }
                        done(url, []);
                    }, function () { next(list, why); });
                }
                // The same voice on another player first; then any other voice (not the subtitled original unless that was asked), because a
                // working episode with a notice is better than none. At most four relays are asked.
                function fallback(why) {
                    var same = function (v) { return v.key.slice(v.key.indexOf('|') + 1) === studio; };
                    var spare = variants.filter(function (v) { return v !== variant && v.relay && (v.subs === variant.subs); })
                        .sort(function (a, b) { return (same(b) - same(a)) || (!!b.stream - !!a.stream); }); // relay-only players are the catalogue's strongest relays
                    next([variant].filter(function (v) { return v.relay; }).concat(spare).slice(0, 4), why || 'плеєр «' + variant.player + '» не відповів');
                }
                if (!variant.page) return fallback('');
                if (moonPage(variant.page)) {
                    entry.url = variant.page; // the Moon player switch on TVs looks at the episode's own page
                    return moonStream(variant.page, function (stream, subtitles, quality) { entry.streamAt = Date.now(); entry.quality = quality || entry.quality || 0; done(stream, subtitles); }, fallback);
                }
                if (zetPage(variant.page)) return zetStream(variant.page, done, fallback);
                ashdiStream(variant.page, done, fallback);
            }, failure);
            return function () {
                stopped = true;
                if (check && check.abort) check.abort();
                if (typeof cancel === 'function') cancel();
            };
        }

        // 3. episode list with watch progress; the whole list becomes the player's playlist
        function resolveEntry(entry, success, failure) {
            if (entry.supported === false) return failure('плеєр ' + entry.player + ' поки не підтримується');
            if (entry.stream && (!moonPage(entry.url) || moonStreamFresh(entry))) return success(entry.stream);
            if (source === 'kodik') return failure('Kodik відкривається у власному плеєрі');
            if (source === 'uafilms' && entry.ref && entry.ref.variant) return uafilmsStream(entry, success, failure);
            if (source === 'uafix') return uafixStream(entry.url, entry.kind, function (stream, subtitles) { entry.subtitles = subtitles; success(entry.stream = stream); }, failure);
            if (source === 'dorama') return doramaStream(entry.ref, function (stream, subtitles) { entry.subtitles = subtitles; success(entry.stream = stream); }, failure);
            if (source === 'animeon') return animeonStream(entry.ref, entry.wantSubtitles, function (stream, subtitles) { entry.subtitles = subtitles; success(entry.stream = stream); }, failure);
            if (media(entry.url)) return success(entry.stream = entry.url);
            if (moonPage(entry.url)) return moonStream(entry.url, function (stream, subtitles, quality) { entry.streamAt = Date.now(); entry.subtitles = subtitles; entry.quality = quality || entry.quality || 0; success(entry.stream = stream); }, failure);
            if (!ashdiPage(entry.url)) return failure('плеєр не підтримується');
            ashdiStream(entry.url, function (stream, subtitles) { entry.subtitles = subtitles; success(entry.stream = stream); }, failure);
        }

        this.resolve = function (entry, success, failure) {
            if (entry.stream && (!moonPage(entry.url) || moonStreamFresh(entry))) return success(entry.stream);
            var listener = [success, failure], job = entry.resolving;
            if (job) job.listeners.push(listener);
            else {
                job = entry.resolving = {listeners: [listener]};
                var limit = source === 'uafilms' ? 45 : source === 'kodik' ? 30 : 20;
                job.timer = setTimeout(function () { finish('', 'джерело не відповіло за ' + limit + ' секунд'); }, limit * 1000);
                job.cancel = resolveEntry(entry, function (url) { finish(url, ''); }, function (why) { finish('', why); });
            }
            function stop() {
                entry.resolving = null;
                clearTimeout(job.timer);
                if (typeof job.cancel === 'function') job.cancel();
            }
            function finish(url, why) {
                if (entry.resolving !== job) return;
                stop();
                job.listeners.splice(0).forEach(function (pair) { if (url) pair[0](url); else pair[1](why); });
            }
            return function () {
                if (entry.resolving !== job) return;
                var index = job.listeners.indexOf(listener);
                if (index >= 0) job.listeners.splice(index, 1);
                if (!job.listeners.length) stop();
            };
        };

        // Kodik's own web player (with its ads) in a full-screen frame; Back returns to the list. The time and the episode the player reports
        // are stored as Lampa watch progress, and the player's own switch to the next episode is followed.
        this.playKodik = function (entry) {
            var url = kodikIframeUrl(entry.ref);
            if (!url) return Lampa.Noty.show('Kodik: для цієї серії немає адреси плеєра.');
            var current = entry, savedAt = 0, back = Lampa.Controller.enabled().name;
            function save(force) {
                var view = current && current.timeline;
                if (!view || !(view.duration > 0) || !window.Lampa || !Lampa.Timeline || typeof Lampa.Timeline.update !== 'function') return;
                if (!force && Date.now() - savedAt < 10000) return;
                savedAt = Date.now();
                Lampa.Timeline.update(view);
                mirrorTimeline(current);
            }
            Lampa.Noty.show('ДубльUA v' + VERSION + ' · Kodik (власний плеєр)');
            kodikFrameOpen(url, {
                onTime: function (time, duration) {
                    var view = current && current.timeline;
                    if (!view || !(duration > 0)) return;
                    view.time = time; view.duration = duration; view.percent = Math.min(100, Math.round(time / duration * 100));
                    save(false);
                },
                onEpisode: function (seasonNumber, episodeNumber) {
                    var next = entries.filter(function (other) { return other.ref && other.ref.season === seasonNumber && other.ref.number === episodeNumber; })[0];
                    if (next && next !== current) { save(true); current = next; }
                },
                onEnded: function () {
                    var view = current && current.timeline;
                    if (view) { view.percent = 100; if (view.duration > 0) view.time = view.duration; save(true); }
                },
                onClose: function () {
                    save(true);
                    if (!closed) {
                        if (refreshWatched) refreshWatched();
                        try { Lampa.Controller.toggle(back); } catch (e) {}
                    }
                }
            });
        };

        // ---- Replacing an episode that does not start (every source, present and future) ----------------------------------------
        // Order: the same episode on another player of this source (the same voice first), then the same episode through the UAFilms
        // catalogue by the card's TMDB number, its season and episode (the same studio first). Never another episode number, never subtitles
        // instead of a voice-over (or the reverse), at most 3 + 4 tries inside REPLACE_BUDGET. Watch progress stays on the episode of this card.
        var REPLACE_BUDGET = 25000;
        var GENERIC_PARTS = /^(?:озвучення|субтитри|ashdi|moon|uaflix|zetvideo|tortuga|fenix|плеєр|українська озвучка|українські субтитри|російська озвучка)$/;
        function studioParts(label) {
            return String(label || '').toLowerCase().split(/\s*·\s*/).map(function (part) { return part.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim(); })
                .filter(function (part) { return part.length >= 2 && !GENERIC_PARTS.test(part); });
        }
        function sameStudio(label, wanted) {
            return studioParts(label).some(function (part) { return wanted.some(function (w) { return part === w || part.indexOf(w) >= 0 || w.indexOf(part) >= 0; }); });
        }
        function replaceEpisode(entry, success, failure) {
            var stopped = false, cancels = [], current = voices[voiceIndex] || {episodes: []};
            var number = (entry.info && entry.info.number) || 0, wanted = studioParts(current.label), subs = /субтитр/i.test(current.label || '');
            function stop() { stopped = true; clearTimeout(timer); cancels.splice(0).forEach(function (cancel) { try { cancel(); } catch (e) {} }); }
            function give() { if (!stopped) { stop(); failure(); } }
            var timer = setTimeout(give, REPLACE_BUDGET);
            function episodeOf(voice) {
                if (!number) return current.episodes.length === 1 && voice.episodes.length === 1 ? voice.episodes[0] : null; // a film: its one entry
                return voice.episodes.filter(function (e) { return episodeInfo(e.title, item && item.title).number === number; })[0] || null;
            }
            var spares = voices.filter(function (v) { return v !== current && v.supported !== false && /субтитр/i.test(v.label || '') === subs; })
                .map(function (v) { return {voice: v, episode: episodeOf(v)}; }).filter(function (x) { return x.episode; })
                .sort(function (a, b) {
                    return ((b.voice.label === current.label) - (a.voice.label === current.label)) || (sameStudio(b.voice.label, wanted) - sameStudio(a.voice.label, wanted));
                }).slice(0, 3);
            function local(i) {
                if (stopped) return;
                var x = spares[i];
                if (!x) return remote();
                var e = x.episode;
                var spare = {url: e.url, ref: e.ref, kind: e.kind, wantSubtitles: e.subtitles, subtitles: e.subs, quality: e.quality || 0, supported: true,
                    player: x.voice.player || '', info: entry.info, title: entry.title, timeline: entry.timeline};
                cancels.push(self.resolve(spare, function (url) {
                    if (stopped) return;
                    prepareStream(spare, url, function () { if (stopped) return; stop(); success(spare, x.voice.label); });
                }, function () { local(i + 1); }));
            }
            function remote() {
                if (stopped) return;
                var tmdb = String(movie.id || ''), s = 0, e = 1;
                if (source === 'uafilms' || !/^\d{1,10}$/.test(tmdb) || !sourceAllowed('uafilms') || uafilmsBlocked()) return give();
                if (isTv) {
                    // The season is TMDB's: the source's own season when the card lists it with enough episodes, or the card's only season.
                    if (!number) return give();
                    var listed = (movie.seasons || []).filter(function (x) { return x && x.season_number > 0 && x.episode_count > 0; });
                    var only = listed.length === 1 ? listed[0].season_number : (!listed.length && parseInt(movie.number_of_seasons, 10) === 1 ? 1 : 0);
                    s = season > 0 && listed.some(function (x) { return x.season_number === season && x.episode_count >= number; }) ? season : only;
                    if (!s) return give();
                    e = number;
                }
                cancels.push(uafilmsSources(tmdb, s, e, function (variants) {
                    if (stopped) return;
                    var list = variants.filter(function (v) { return v.relay && v.subs === subs; }).sort(function (a, b) {
                        return (sameStudio(b.label, wanted) - sameStudio(a.label, wanted)) || (!!b.stream - !!a.stream);
                    }).slice(0, 4);
                    (function next(i) {
                        if (stopped) return;
                        var v = list[i];
                        if (!v) return give();
                        var url = uafilmsPlayUrl(v, s, e);
                        var xhr = probeHlsRelay(url, function () {
                            if (stopped) return;
                            stop();
                            success({url: 'uafilms:' + tmdb + ':' + s + ':' + e + ':' + v.key, ref: {}, stream: url, subtitles: [], quality: 0, supported: true,
                                player: v.player, info: entry.info, title: entry.title, timeline: entry.timeline}, 'UAFilms · ' + v.label);
                        }, function () { next(i + 1); });
                        cancels.push(function () { if (xhr && xhr.abort) xhr.abort(); });
                    })(0);
                }, give));
            }
            local(0);
            return stop;
        }

        this.play = function (index) {
            if (closed) return;
            var entry = entries[index];
            if (!entry || entry.loading) return;
            if (entry.supported === false) return Lampa.Noty.show('ДубльUA: плеєр ' + entry.player + ' поки не підтримується. Обери інший плеєр угорі.');
            if (source === 'kodik') return self.playKodik(entry);
            if (cancelPlay) cancelPlay();
            var mine = openSeq, playingToken = token, request = ++playSeq;
            entry.loading = true; launching = true;
            self.activity.loader(true);
            var slowNote = source === 'uafilms' && !entry.stream ? 'UAFilms шукає серію, вперше це може тривати до 30 секунд' : '';
            if (!versionNoticeShown) {
                versionNoticeShown = true;
                Lampa.Noty.show('ДубльUA v' + VERSION + ' · ' + entry.info.label + (slowNote ? ' · ' + slowNote : ''));
            } else if (slowNote) Lampa.Noty.show('ДубльUA: ' + slowNote);
            // Lampa's external (Android) player is handed only playlist items whose url is a plain string, so lazy
            // links would be dropped and "next" would do nothing. Resolve a window around this episode up front;
            // the rest stays lazy for Lampa's built-in player.
            var behind = PLAYLIST_BEHIND, ahead = PLAYLIST_AHEAD;
            if (source === 'uafix') { behind = UAFIX_BEHIND; ahead = UAFIX_AHEAD; }
            if (source === 'uafilms') { behind = 0; ahead = 0; }
            if (source === 'animeon') { behind = ANIMEON_BEHIND; ahead = ANIMEON_AHEAD; }
            if (source === 'dorama') { behind = DORAMA_BEHIND; ahead = DORAMA_AHEAD; }
            var android = Lampa.Platform && Lampa.Platform.is('android');
            var from = android ? Math.max(0, index - behind) : index, to = android ? Math.min(entries.length - 1, index + ahead) : index;
            var pending = to - from + 1, failure = '', selectedFailure = '', failed = [], started = false, grace = null, chosen = entry, replaced = false;
            var jobs = [], canceled = false;
            cancelPlay = function () {
                canceled = true;
                clearTimeout(grace);
                entry.loading = false;
                jobs.forEach(function (cancel) { cancel(); });
            };
            // The chosen episode starts as soon as its own address is ready. Neighbours get NEIGHBOUR_GRACE more;
            // one slow neighbour used to hold the whole start for up to 25 seconds. Late ones stay lazy items.
            function settled(next, why) {
                pending--;
                if (why) failed.push(next);
                if (next === entry && pending > 0 && !why) grace = setTimeout(launch, NEIGHBOUR_GRACE);
                if (pending <= 0 || (next === entry && why)) launch();
            }
            function launch() {
                if (started || canceled) return;
                started = true; clearTimeout(grace);
                entry.loading = false;
                if (closed || mine !== openSeq || playingToken !== token || request !== playSeq) return;
                self.activity.loader(false);
                if (chosen === entry && (!entry.stream || selectedFailure) && !replaced) {
                    // Before giving up on this source: the same episode elsewhere.
                    replaced = true;
                    started = false; entry.loading = true;
                    self.activity.loader(true);
                    jobs.push(replaceEpisode(entry, function (spare, label) {
                        if (canceled || closed || mine !== openSeq || request !== playSeq) return;
                        try { Lampa.Noty.show('ДубльUA: «' + (voices[voiceIndex] ? voices[voiceIndex].label : entry.player) + '» не відповідає, граю «' + label + '»'); } catch (e) {}
                        chosen = spare;
                        launch();
                    }, function () {
                        if (canceled || closed || mine !== openSeq || request !== playSeq) return;
                        launch();
                    }));
                    return;
                }
                if (!chosen.stream || (chosen === entry && selectedFailure)) {
                    launching = false;
                    var why = 'Не вдалося отримати відео: ' + reason(selectedFailure || failure) + '.' + (replaced ? ' Заміни в інших плеєрах і в UAFilms теж не знайшлося.' : '');
                    if (fallback(why)) return;
                    playbackStatus(moonPage(entry.url) ? 'AT-M1' : 'AT-P1', why + ' Спробуй іншу серію чи плеєр.');
                    if (refreshEpisodes) refreshEpisodes();
                    return;
                }
                try { if (movie.id) Lampa.Favorite.add('history', movie, 100); } catch (e) {}
                // Lampa's player prints the card's title above the episode; a card without a translation shows the original name.
                var shown = (item && source !== 'anilibria' && item.title) || displayName(); // AniLibria's own titles are Russian
                var card = Object.assign({}, movie, {title: shown, name: shown});
                playbackStatus('', '');
                var first = Object.assign({title: entry.title, timeline: entry.timeline, card: card, anitube_owner: playbackOwner, anitube_version_shown: true, anitube_moon: !!moonPage(chosen.url)}, playerFile(chosen));
                if (chosen.subtitles && chosen.subtitles.length) first.subtitles = chosen.subtitles;
                var playlist = [];
                entries.forEach(function (other, n) {
                    if (n === index) return playlist.push(first);
                    if (android && other.stream) return playlist.push(Object.assign({title: other.title, timeline: other.timeline, card: card, anitube_owner: playbackOwner, anitube_moon: !!moonPage(other.url), subtitles: other.subtitles && other.subtitles.length ? other.subtitles : undefined}, playerFile(other)));
                    if (android && failed.indexOf(other) >= 0 && !moonPage(other.url)) return; // resolution failed, leave it out
                    var cell = {
                        title: other.title,
                        timeline: other.timeline,
                        card: card,
                        anitube_owner: playbackOwner, anitube_moon: !!moonPage(other.url),
                        url: function (call) {
                            function apply(target) {
                                Object.assign(cell, playerFile(target));
                                cell.anitube_moon = !!moonPage(target.url);
                                if (target.subtitles && target.subtitles.length) cell.subtitles = target.subtitles;
                                call();
                            }
                            self.resolve(other, function (url) {
                                prepareStream(other, url, function () { apply(other); });
                            }, function () {
                                replaceEpisode(other, function (spare, label) {
                                    try { Lampa.Noty.show('ДубльUA: «' + (voices[voiceIndex] ? voices[voiceIndex].label : other.player) + '» не відповідає, граю «' + label + '»'); } catch (e) {}
                                    apply(spare);
                                }, function () { cell.url = ''; call(); });
                            });
                        }
                    };
                    playlist.push(cell);
                });
                if (first.anitube_moon) useMoonPlayer();
                if (first.anitube_native_prepared) useNativePlayback(playbackOwner);
                cleanPlayer(true);
                Lampa.Player.play(first);
                // The playlist lets the player's next/previous buttons switch episodes without leaving it.
                Lampa.Player.playlist(playlist);
            }
            for (var n = from; n <= to && !canceled; n++) (function (next) {
                var done = false;
                var wait = source === 'uafilms' ? 50 : 25;
                var deadline = setTimeout(function () { finish('сервер не відповів за ' + wait + ' секунд'); }, wait * 1000);
                function finish(why) {
                    if (done || canceled) return;
                    done = true; clearTimeout(deadline);
                    if (why && !failure) failure = why;
                    if (why && next === entry) selectedFailure = why;
                    settled(next, why);
                }
                var unsubscribe = self.resolve(next, function (url) {
                    if (canceled) return;
                    prepareStream(next, url, function () { finish(''); });
                }, finish);
                var cancel = function () { clearTimeout(deadline); if (typeof unsubscribe === 'function') unsubscribe(); };
                if (canceled) cancel(); else jobs.push(cancel);
            })(entries[n]);
        };

        this.start = function (first) {
            if (closed || !active() || menuOpen()) return;
            try { Lampa.Background.immediately(Lampa.Utils.cardImgBackgroundBlur ? Lampa.Utils.cardImgBackgroundBlur(movie) : Lampa.Utils.cardImgBackground(movie)); } catch (e) {}
            Lampa.Controller.add('content', {
                toggle: function () {
                    if (watchedDirty && refreshWatched) refreshWatched();
                    if (refreshEpisodes) refreshEpisodes();
                    collectionDirty = false;
                    lastScrollRow = -1;
                    Lampa.Controller.collectionSet(scroll.render());
                    if (rows.length) focusAt(cur.r, cur.c, true);
                },
                up: function () { if (cur.r <= 0) Lampa.Controller.toggle('head'); else focusAt(cur.r - 1, rows[cur.r - 1].length > cur.c ? cur.c : 0, false); },
                down: function () { if (cur.r < rows.length - 1) focusAt(cur.r + 1, 0, false); },
                left: function () { if (cur.c > 0) focusAt(cur.r, cur.c - 1, false); else Lampa.Controller.toggle('menu'); },
                right: function () { if (rows[cur.r] && cur.c < rows[cur.r].length - 1) focusAt(cur.r, cur.c + 1, false); },
                enter: function () { var el = rows[cur.r] && rows[cur.r][cur.c]; if (el) $(el).trigger('hover:enter'); },
                long: function () { var el = rows[cur.r] && rows[cur.r][cur.c]; if (el) $(el).trigger('hover:long'); },
                back: this.back
            });
            Lampa.Controller.toggle('content');
        };

        this.render = function () { return html; };
        this.back = function () {
            invalidateWork();
            cancelRequests(titleScope);
            Lampa.Activity.backward();
        };
        this.pause = function () {};
        this.stop = function () {};
        this.destroy = function () {
            closed = true;
            invalidateWork();
            cancelRequests(titleScope);
            Object.keys(tmdbPending).forEach(function (number) { tmdbPending[number].cancel(); });
            if (moonWatchStop) moonWatchStop();
            if (moonQualityStop) moonQualityStop();
            if (playbackListener && Lampa.Player.listener && Lampa.Player.listener.remove) Lampa.Player.listener.remove('start', playbackListener);
            if (playerCloseListener && Lampa.Player.listener && Lampa.Player.listener.remove) Lampa.Player.listener.remove('destroy', playerCloseListener);
            if (timelineListener && Lampa.Timeline && Lampa.Timeline.listener && Lampa.Timeline.listener.remove) Lampa.Timeline.listener.remove('update', timelineListener);
            refreshWatched = null;
            cleanPlayer(false);
            restoreNativePlayback(playbackOwner);
            try { scroll.destroy(); } catch (e) {}
            if (html) html.remove();
            html = null;
        };
    }

    // The source list is shown in groups, so a new source is one more line under the right heading instead of one more flat item.
    function sourceMenu(entries) {
        var shown = entries.filter(function (entry) { return sourceAllowed(entry.value); });
        var menu = [], last = '';
        shown.forEach(function (entry) {
            if (entry.group !== last) { menu.push({title: entry.group, separator: true}); last = entry.group; }
            menu.push(entry);
        });
        return menu;
    }
    function open(movie, options) {
        Lampa.Component.add(COMPONENT, component);
        Lampa.Activity.push({url: '', title: 'ДубльUA', component: COMPONENT, movie: movie || {}, page: 1,
            follow: !!(options && options.follow), aniSource: options && options.source});
    }

    // ---- Following: an "AniTube" tab in Lampa's bell for new subtitle / voice-over episodes of starred titles ------------
    // Lampa polls nothing itself (its own premieres arrive from CUB), so the plugin asks AniTube for the playlist of each followed
    // title: once after Lampa has started, then at most every FOLLOW_EVERY per title, one title at a time with a pause between.
    // Everything is stored on this device only: the list in Lampa's storage, the notices in the bell's own IndexedDB table.
    var FOLLOW_STORE = 'anitube_follow', FOLLOW_EVERY = 5 * 60 * 1000, FOLLOW_RETRY = 10 * 60 * 1000, FOLLOW_MAX = 15, FOLLOW_GAP = 2500;
    // A star on a title that AniTube does not have (yet) stays in the list; the title is looked for again every FOLLOW_FIND, for FOLLOW_GIVE_UP.
    var FOLLOW_FIND = 6 * 3600 * 1000, FOLLOW_GIVE_UP = 30 * 24 * 3600 * 1000, FOLLOW_TICK = 60 * 1000;
    var FOLLOW_MODES = {any: 'Будь-що', subs: 'Субтитри', dub: 'Озвучення'};
    var followButtons = [], followBusy = false, followLooking = {};

    function starSvg(on, cls) {
        return '<svg' + (cls ? ' class="' + cls + '"' : '') + ' viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">' +
            '<path d="M12 2.6l2.8 6 6.6.8-4.9 4.5 1.3 6.5L12 17.1l-5.8 3.3 1.3-6.5-4.9-4.5 6.6-.8z" fill="' + (on ? '#4cd964' : '#9aa0a6') + '"></path></svg>';
    }
    function followAll() {
        var all = Lampa.Storage.get(FOLLOW_STORE, '{}');
        if (typeof all === 'string') { try { all = JSON.parse(all); } catch (e) { all = {}; } }
        return all && typeof all === 'object' ? all : {};
    }
    // Silent: the list belongs to this device and must not be pushed to a shared account.
    function followSave(all) { Lampa.Storage.set(FOLLOW_STORE, all, true); }
    function followGet(id) { return id ? followAll()[String(id)] || null : null; }
    function followMode() {
        return 'any';
    }
    // Enough of the TMDB card to open the screen again later: plain values only, long texts cut.
    function followCard(movie) {
        var card = {};
        Object.keys(movie || {}).forEach(function (name) {
            var value = movie[name];
            if (typeof value === 'string') card[name] = value.length > 400 ? value.slice(0, 400) : value;
            else if (typeof value === 'number' || typeof value === 'boolean') card[name] = value;
        });
        return card;
    }
    // Longest list of episodes per kind, over the players the plugin can play (Ashdi, Moon). Another team's list of the same
    // length changes nothing, so a second team's subtitles for a known episode are never announced again.
    function followSnapshot(variants) {
        var snap = {subs: 0, dub: 0, team: {subs: '', dub: ''}};
        (variants || []).forEach(function (variant) {
            if (!/ashdi|moon/i.test(variant.player)) return;
            var kind = /субтит/i.test(variant.mode) ? 'subs' : /озвуч/i.test(variant.mode) ? 'dub' : '';
            if (!kind || variant.episodes.length <= snap[kind]) return;
            snap[kind] = variant.episodes.length;
            snap.team[kind] = variant.variant || '';
        });
        return snap;
    }
    function followChanges(record, snap) {
        var seen = record.seen || {}, out = [];
        ['subs', 'dub'].forEach(function (kind) {
            var before = seen[kind] || 0;
            if (snap[kind] > before && (record.mode === 'any' || record.mode === kind)) out.push({kind: kind, from: before + 1, to: snap[kind], team: snap.team[kind]});
        });
        return out;
    }
    function followNotice(record, change, time) {
        var labels = [change.from === change.to ? 'Серія ' + change.to : 'Серії ' + change.from + '–' + change.to];
        if (record.total && change.to >= record.total) labels.push('Остання');
        return {
            id: 'anitube:' + record.id + ':' + change.kind + ':' + change.to,
            from: 'anitube',
            time: time,
            title: record.title,
            text: (change.kind === 'subs' ? 'Субтитри' : 'Озвучення') + (change.team ? ' · ' + change.team : ''),
            labels: labels,
            poster: (record.card && record.card.poster_path) || '',
            // No "card" field on purpose: that would make the bell open Lampa's own page instead of ours.
            anitube_card: record.card,
            anitube_url: record.url,
            follow: record.id
        };
    }
    // The bell gets its own tab once Lampa is ready. False on a Lampa without the notice classes.
    function noticeReady() {
        try {
            if (!window.Lampa || !Lampa.Notice || !Lampa.NoticeClassLampa || !Lampa.Notice.classes) return false;
            if (!Lampa.Notice.classes.anitube) {
                Lampa.Notice.addClass('anitube', new Lampa.NoticeClassLampa({name: 'ДубльUA', db_name: 'anitube_notice'}));
                Lampa.Notice.listener.follow('select', function (e) {
                    if (!e || e.display !== 'anitube' || !e.element) return;
                    var card = e.element.anitube_card;
                    try { Lampa.Notice.close(); } catch (x) {}
                    if (card && card.id) followOpen({card: card, url: e.element.anitube_url, title: e.element.title});
                });
            }
            return true;
        } catch (e) { return false; }
    }
    function rememberFollowTitle(record) {
        if (!record.url) return;
        var all = Lampa.Storage.get('anitube_choice', '{}');
        if (!all || typeof all !== 'object') all = {};
        var key = String(record.card.id), choice = all[key] || {};
        var titles = Object.assign({}, choice.titles || {});
        titles.anitube = {title: record.url, name: record.title};
        all[key] = Object.assign({}, choice, {titles: titles});
        Lampa.Storage.set('anitube_choice', all);
    }
    // A notification about a particular AniTube release opens that release explicitly.
    function followOpen(record) {
        if (!record || !record.card) return;
        rememberFollowTitle(record);
        open(record.card, record.url ? {source: 'anitube'} : null);
    }
    // From the followed list: Lampa's own page of the title (the one with "Watch", bookmarks, reactions). The AniTube page that is followed is
    // remembered, so "Watch -> AniTube" from there opens that page; the source is then chosen by hand.
    function followOpenCard(record) {
        if (!record || !record.card) return;
        rememberFollowTitle(record);
        var card = record.card;
        Lampa.Activity.push({
            url: '',
            component: 'full',
            id: card.id,
            method: card.number_of_seasons || card.seasons || card.name || card.first_air_date ? 'tv' : 'movie',
            card: card,
            source: card.source || 'tmdb'
        });
    }
    // Resolves with true when the notice is stored (or already was); false keeps the episode "unseen" so the next check retries.
    function followPush(element, done) {
        if (noticeReady()) {
            Lampa.Notice.pushNotice('anitube', element, function () { done(true); }, function (why) { done(/already/i.test(String(why))); });
        } else {
            try { Lampa.Noty.show('ДубльUA: ' + element.title + ' · ' + element.text + ' · ' + element.labels[0], {time: 8000}); } catch (e) {}
            done(true);
        }
    }
    // A followed title without an AniTube page: look it up (the same way as for a new star); the next run reads its playlist.
    function followFind(id, done) {
        var record = followAll()[id];
        if (!record) return done();
        followResolve(record.card || {}, function (found) {
            var all = followAll(), rec = all[id], now = Date.now();
            if (!rec) return done();
            if (found.pick) {
                rec.url = found.pick.url; rec.title = found.pick.title;
                rec.total = +((String(found.pick.note || '').match(/(\d+)\s*з\s*(\d+)/) || [])[2] || 0);
                rec.next = 0; delete rec.gaveUp;
                rec.t = now; followSyncSoon();
            } else {
                rec.next = now + (found.failed ? FOLLOW_RETRY : FOLLOW_FIND);
                if (!found.failed && now - (rec.searchFrom || rec.added || now) > FOLLOW_GIVE_UP) rec.gaveUp = true;
            }
            followSave(all);
            followChanged();
            done();
        });
    }
    function followCheck(id, done) {
        var record = followAll()[id], finished = false, timer = null, latest = null;
        if (!record) return done();
        if (!record.url) return followFind(id, done);
        if (followNeedsTitle(record)) return followRetitle(id, function () { followCheck(id, done); });
        function end(snap) {
            if (finished) return;
            finished = true; clearTimeout(timer);
            var now = Date.now();
            function save(seen) {
                var all = followAll();
                if (!all[id]) return done();
                if (seen) {
                    // The date shown in the list is when an episode first became available to the plugin: the time of the check that saw the count grow.
                    // The first look only learns what is there and dates nothing.
                    var before = all[id].seen;
                    if (before) {
                        var when = Object.assign({}, all[id].when || {});
                        ['subs', 'dub'].forEach(function (kind) { if ((seen[kind] || 0) > (before[kind] || 0)) when[kind] = now; });
                        all[id].when = when;
                    }
                    all[id].seen = seen;
                }
                if (latest) all[id].lastNew = latest;
                all[id].next = now + (seen ? FOLLOW_EVERY : FOLLOW_RETRY);
                if (seen) all[id].checked = now;
                followSave(all);
                followChanged();
                done();
            }
            if (!snap) return save(null);
            // The first check only learns what is there already.
            var changes = record.seen ? followChanges(record, snap) : [];
            var seen = {subs: (record.seen && record.seen.subs) || 0, dub: (record.seen && record.seen.dub) || 0};
            ['subs', 'dub'].forEach(function (kind) {
                if (!changes.some(function (change) { return change.kind === kind; })) seen[kind] = Math.max(seen[kind], snap[kind]);
            });
            if (!changes.length) return save(seen);
            var left = changes.length;
            changes.forEach(function (change) {
                followPush(followNotice(record, change, now), function (ok) {
                    if (ok) seen[change.kind] = Math.max(seen[change.kind], change.to);
                    if (ok) latest = {kind: change.kind, to: change.to, team: change.team, time: now};
                    if (--left === 0) save(seen);
                });
            });
        }
        timer = setTimeout(function () { end(null); }, 45000);
        fetchPlaylist(record.url, function (data) {
            if (!data || !data.success || !data.response) return end(null);
            var variants;
            try { variants = sources(data.response, record.url); } catch (e) { return end(null); }
            end(variants.length ? followSnapshot(variants) : null);
        }, function () { end(null); });
    }
    // Nothing is asked in the background while a video is open: the home connection and an older TV have enough to do.
    function followPlaying() {
        try { return !!(Lampa.Player && Lampa.Player.opened && Lampa.Player.opened()); } catch (e) { return false; }
    }
    function followRun() {
        if (followBusy || !window.Lampa || followPlaying()) return;
        noticeReady();
        var all = followAll(), now = Date.now();
        var due = Object.keys(all).filter(function (id) { return !all[id].gaveUp && (!all[id].next || all[id].next <= now); }).slice(0, FOLLOW_MAX);
        if (!due.length) return;
        followBusy = true;
        (function step(i) {
            if (i >= due.length || followPlaying()) { followBusy = false; return; }
            followCheck(due[i], function () { setTimeout(function () { step(i + 1); }, FOLLOW_GAP); });
        })(0);
    }
    // The star in Lampa's header next to the bell: the followed titles with posters, newest episode first, like the bell's list.
    var followHeadIcon = null;
    function followHead() {
        try {
            if (followHeadIcon || !Lampa.Head || !Lampa.Head.addIcon) return;
            followHeadIcon = Lampa.Head.addIcon(starSvg(true, '').replace('fill="#4cd964"', 'fill="currentColor"'), followPanel);
            followHeadIcon.addClass('anitube-follow-head');
        } catch (e) {}
    }
    function followWhen(record) {
        var mode = record.mode && record.mode !== 'any' && FOLLOW_MODES[record.mode] ? ' · ' + FOLLOW_MODES[record.mode] : '';
        if (!record.url) return (record.gaveUp ? 'Не знайдено на AniTube (утримуй ОК для повтору)' : 'Очікує появи на AniTube') + mode;
        var last = record.lastNew;
        if (last) return (last.kind === 'subs' ? 'Субтитри' : 'Озвучення') + (last.team ? ' · ' + last.team : '') + ' · серія ' + last.to + mode;
        var seen = record.seen;
        if (!seen) return 'Ще не перевірено' + mode;
        return 'Субтитри: ' + (seen.subs || 0) + ' · Озвучення: ' + (seen.dub || 0) + (record.total ? ' з ' + record.total : '') + mode;
    }
    function followLatest(record) {
        var when = record.when || {};
        return Math.max(when.subs || 0, when.dub || 0, (record.lastNew && record.lastNew.time) || 0);
    }
    function followTime(value) {
        try { return value ? Lampa.Utils.parseTime(value).short : ''; } catch (e) { return ''; }
    }
    function followPanel() {
        var all = followAll(), ids = Object.keys(all);
        if (!Lampa.Modal || !Lampa.Template) return followList();
        var html = $('<div></div>');
        ids.sort(function (a, b) {
            return (followLatest(all[b]) || all[b].added || 0) - (followLatest(all[a]) || all[a].added || 0);
        });
        function close() {
            Lampa.Modal.close();
            Lampa.Controller.toggle('head');
        }
        ids.forEach(function (id) {
            var record = all[id], item = Lampa.Template.get('notice_card', {});
            var poster = record.card && record.card.poster_path;
            item.addClass(poster ? 'image--poster' : 'image--none');
            item.find('.notice__title').text(record.title || '');
            item.find('.notice__time').text(followTime(followLatest(record)));
            item.find('.notice__descr').text(followWhen(record));
            if (poster) {
                var img = item.find('.notice__img img')[0];
                if (img) {
                    img.loading = 'lazy';
                    img.decoding = 'async';
                    img.onload = function () { item.addClass('image--loaded'); };
                    img.onerror = function () { img.src = './img/img_broken.svg'; };
                    img.src = /^https?:/.test(poster) ? poster : Lampa.TMDB.image('t/p/w300' + (poster.charAt(0) === '/' ? '' : '/') + poster);
                }
            }
            item.on('hover:enter', function () { close(); followOpenCard(record); });
            // Holding OK opens the same menu as the settings list: mode, open, remove.
            item.on('hover:long', function () { close(); followMenu(id, 'head'); });
            html.append(item);
        });
        if (!ids.length) html.append($('<div class="about"></div>').text('Тут будуть аніме із зірочкою. Натисни зірочку на картці аніме, щоб стежити за новими серіями.'));
        Lampa.Modal.open({title: 'Мої стеження' + (ids.length ? ' (' + ids.length + ')' : ''), html: html, size: 'medium', onBack: close});
    }
    function followStart() {
        function go() {
            followHead();
            setTimeout(followRun, 8000);
            setInterval(followRun, FOLLOW_TICK);
            setTimeout(followSync, 5000);
            setInterval(followSync, SYNC_EVERY);
        }
        if (window.appready) go();
        else Lampa.Listener.follow('app', function (e) { if (e.type === 'ready') go(); });
    }
    function followPaint(button, movie) {
        var on = !!followGet(movie.id);
        button.toggleClass('anitube-follow--on', on);
        button.html(starSvg(on, '') + '<span>' + (on ? 'Стежу' : 'Стежити') + '</span>');
    }
    function followChanged() {
        followButtons = followButtons.filter(function (pair) {
            var el = pair[0] && pair[0][0];
            if (el && typeof document !== 'undefined' && document.contains && !document.contains(el)) return false;
            try { followPaint(pair[0], pair[1]); } catch (e) {}
            return true;
        });
    }
    // item = the AniTube page; without it the title is only listed, and the plugin keeps looking for it on AniTube.
    function followAdd(movie, item) {
        if (!movie || !movie.id) return;
        var all = followAll(), id = String(movie.id);
        if (!item || !item.url) {
            if (all[id]) return;
            var own = movie.title || movie.name || movie.original_title || movie.original_name || 'ДубльUA';
            all[id] = {id: id, url: '', title: own, mode: followMode(), added: Date.now(), total: 0, card: followCard(movie), next: 0, t: Date.now()};
            followSave(all);
            followGoneClear(id);
            followSyncSoon();
            followChanged();
            Lampa.Noty.show('ДубльUA: стежу за «' + own + '»');
            setTimeout(followRun, 1500);
            return;
        }
        var total = +((String(item.note || '').match(/(\d+)\s*з\s*(\d+)/) || [])[2] || 0);
        var record = all[id] || {mode: followMode(), added: Date.now()};
        delete record.gaveUp;
        // Another season's page restarts the count: its episodes are new, but nothing is announced for the first look.
        if (record.url && record.url !== item.url) delete record.seen;
        all[id] = Object.assign(record, {id: id, url: item.url, title: item.title, total: total, card: followCard(movie), next: 0, t: Date.now()});
        followSave(all);
        followGoneClear(id);
        followSyncSoon();
        followChanged();
        Lampa.Noty.show('ДубльUA: стежу за «' + item.title + '»');
        setTimeout(followRun, 1500);
    }
    function followRemove(id) {
        var all = followAll();
        if (!all[String(id)]) return;
        delete all[String(id)];
        followSave(all);
        var gone = followGone();
        gone[String(id)] = Date.now();
        followGoneSave(gone);
        followChanged();
        followSyncSoon();
        Lampa.Noty.show('ДубльUA: більше не стежу');
    }
    // A title in the list that is not written in Ukrainian (the card's Japanese name, kept when AniTube did not answer at the moment of adding):
    // AniTube is searched with the card's names and the followed page's own title is taken. Tried at most once in six hours.
    function followNeedsTitle(record) {
        return !!(record && record.url && !/[а-яіїєґ]/i.test(record.title || '') && (!record.titleTry || Date.now() - record.titleTry > FOLLOW_FIND));
    }
    function followRetitle(id, done) {
        var record = followAll()[id], card = (record && record.card) || {};
        if (!record) return done();
        var extra = [], waiting = 2;
        function got(list) { extra = extra.concat(list || []); if (--waiting === 0) go(); }
        tmdbTitles(card, got);
        anilistTitles(card, got);
        function go() {
            var tiers = nameTiers(card, unique(extra)), names = [].concat(tiers[0], tiers[1], tiers[2]).slice(0, 3), title = '';
            (function next(i) {
                if (title || i >= names.length) return finish();
                fetchText('search', names[i], function (html) {
                    catalog(html).forEach(function (r) { if (!title && r.url === record.url && r.title) title = r.title; });
                    next(i + 1);
                }, function () { next(i + 1); });
            })(0);
            function finish() {
                var all = followAll(), rec = all[id];
                if (!rec) return done();
                rec.titleTry = Date.now();
                if (title) {
                    var parts = String(title).split(/\s+\/\s+/).map(function (part) { return part.trim(); }).filter(Boolean);
                    title = shortName(parts.length > 1 ? pickName(parts, '') : title);
                }
                if (title && title !== rec.title) { rec.title = title; rec.t = Date.now(); followSyncSoon(); }
                followSave(all);
                followChanged();
                done();
            }
        }
    }

    // ---- The same list on the owner's own TVs: one code typed on each (Settings -> AniTube). Nothing is sent without a code. ----
    // Only the list travels (titles, their AniTube page, the mode). Counts and notices stay on each device, so every TV announces new episodes itself.
    // It is kept by the owner's Cloudflare Worker (/sync, storage SYNC). Removals are remembered as dated marks, so a title removed on one TV does not
    // come back from the other; the newer change of a title wins.
    var FOLLOW_GONE = 'anitube_follow_gone', SYNC_EVERY = 30 * 60 * 1000, syncTimer = null, syncBusy = false, syncAgain = false;
    function syncCode() {
        var code = '';
        try { code = String(Lampa.Storage.get('anitube_sync_code', '') || '').trim().toLowerCase(); } catch (e) {}
        return /^[a-z0-9-]{6,40}$/.test(code) ? code : '';
    }
    function followGone() {
        var gone = Lampa.Storage.get(FOLLOW_GONE, '{}');
        if (typeof gone === 'string') { try { gone = JSON.parse(gone); } catch (e) { gone = {}; } }
        return gone && typeof gone === 'object' ? gone : {};
    }
    function followGoneSave(gone) { Lampa.Storage.set(FOLLOW_GONE, gone, true); }
    function followGoneClear(id) {
        var gone = followGone();
        if (gone[String(id)]) { delete gone[String(id)]; followGoneSave(gone); }
    }
    function followLite(record) {
        return {id: record.id, url: record.url || '', title: record.title || '', mode: record.mode || 'any', card: record.card || {}, added: record.added || 0, total: record.total || 0};
    }
    function followSyncSoon() {
        if (!syncCode()) return;
        clearTimeout(syncTimer);
        syncTimer = setTimeout(function () { followSync(false); }, 3000);
    }
    // Applies the shared list; returns how many titles came from another TV.
    function followMerge(server) {
        if (!server || typeof server !== 'object') return 0;
        var all = followAll(), gone = followGone(), added = 0, changed = false;
        Object.keys(server).forEach(function (id) {
            var entry = server[id];
            if (!entry || !(entry.t > 0)) return;
            var mine = all[id], mineTime = mine ? (mine.t || mine.added || 1) : (gone[id] || 0);
            if (entry.t <= mineTime) return;
            changed = true;
            if (entry.del) {
                if (mine) delete all[id];
                gone[id] = entry.t;
                return;
            }
            var r = entry.r || {}, record = mine || {next: 0, added: r.added || entry.t};
            var moved = !mine || (r.url || '') !== (mine.url || '');
            if (mine && mine.url && moved) delete record.seen;
            if (!mine) added++;
            all[id] = Object.assign(record, {id: id, url: r.url || '', title: r.title || record.title || 'ДубльUA', mode: FOLLOW_MODES[r.mode] ? r.mode : 'any',
                card: r.card && typeof r.card === 'object' ? r.card : (record.card || {}), total: +r.total || 0, t: entry.t});
            if (moved) all[id].next = 0;
            delete gone[id];
        });
        if (changed) { followSave(all); followGoneSave(gone); followChanged(); }
        return added;
    }
    function syncFailure(xhr) {
        var said = '';
        try { said = repairText(JSON.parse(xhr.responseText).error) || ''; } catch (e) {}
        if (said === 'sync_not_configured') return 'у Worker не підключене сховище SYNC';
        if (xhr && xhr.status === 404) return 'Worker ще без синхронізації: потрібен новий код і Deploy';
        if (xhr && xhr.status === 403) return 'ключ Worker не підходить';
        if (said === 'invalid_code') return 'код має бути від 6 латинських літер, цифр чи дефісів';
        return xhr && xhr.status ? 'HTTP ' + xhr.status + (said ? ' – ' + said : '') : 'немає зв\'язку з Worker';
    }
    function followSync(manual) {
        var code = syncCode();
        if (!code) {
            if (manual) Lampa.Noty.show('ДубльUA: синхронізація вимкнена. Введи код від 6 латинських літер, цифр чи дефісів.');
            return;
        }
        if (syncBusy) { syncAgain = true; return; }
        syncBusy = true;
        var all = followAll(), gone = followGone(), items = {};
        Object.keys(all).forEach(function (id) { items[id] = {t: all[id].t || all[id].added || 1, r: followLite(all[id])}; });
        Object.keys(gone).forEach(function (id) { if (!items[id] || gone[id] > items[id].t) items[id] = {t: gone[id], del: true}; });
        function finish(ok, added, xhr) {
            syncBusy = false;
            if (manual) Lampa.Noty.show(ok ? 'ДубльUA: стеження синхронізовано, у списку ' + Object.keys(followAll()).length : 'ДубльUA: синхронізація не вдалася (' + syncFailure(xhr) + ')');
            if (added) setTimeout(followRun, 1500);
            if (syncAgain) { syncAgain = false; followSyncSoon(); }
        }
        try {
            $.ajax({
                url: homeProxy() + '/sync?key=' + encodeURIComponent(homeKey()), type: 'POST', contentType: 'text/plain', dataType: 'json', timeout: 20000, cache: false,
                data: JSON.stringify({code: code, items: items}),
                success: function (data) { finish(true, followMerge(data && data.items)); },
                error: function (xhr) { finish(false, 0, xhr); }
            });
        } catch (e) { finish(false, 0, null); }
    }

    // The star on Lampa's own card page: unfollow, follow the title opened before, or open the screen which follows it once found.
    // False only when the card clearly is not anime: TMDB genres without Animation (16), or Animation from outside Japan, China and Korea
    // (Western cartoons). A card without genres or without a language is given the benefit of the doubt.
    function looksLikeAnime(movie) {
        movie = movie || {};
        var genres = (movie.genres || []).map(function (g) { return g && typeof g === 'object' ? g.id : g; }).concat(movie.genre_ids || []);
        if (!genres.length) return true;
        if (cardContentType(movie) === 'anime') return true;
        return genres.map(Number).indexOf(16) >= 0 && !String(movie.original_language || '').trim();
    }
    function followToggleCard(movie) {
        if (followGet(movie.id)) return followRemove(movie.id);
        // The AniTube list is for anime only; series have Lampa's own bell on the card, films have nothing to follow.
        if (!looksLikeAnime(movie)) {
            var serial = movie.number_of_seasons || movie.name || movie.first_air_date;
            return Lampa.Noty.show('ДубльUA стежить лише за аніме.' + (serial ? ' Для серіалів є дзвіночок Lampa на цій картці.' : ''));
        }
        var all = Lampa.Storage.get('anitube_choice', '{}'), choice = (all && all[String(movie.id)]) || {};
        var title = rememberedTitle(choice, 'anitube');
        if (/^https:\/\/anitube\.in\.ua\//.test(title.title || '')) {
            return followAdd(movie, {url: title.title, title: title.name || movie.title || movie.name || 'ДубльUA', note: ''});
        }
        // Not opened before: the title is looked up on AniTube in the background and added; the screen is never opened for it.
        // A series AniTube does not have (or the site not answering) still goes into the list, and the plugin looks for it again later.
        if (followLooking[movie.id]) return;
        followLooking[movie.id] = true;
        Lampa.Noty.show('ДубльUA: додаю до списку…');
        followResolve(movie, function (found) {
            delete followLooking[movie.id];
            if (found.pick) return followAdd(movie, found.pick);
            if (!found.candidates.length) return followAdd(movie, null);
            var back = Lampa.Controller.enabled().name;
            var items = found.candidates.map(function (r, index) { return {title: r.title, subtitle: r.note || '', index: index}; });
            items.push({title: 'Жоден з цих', subtitle: 'Додати до списку без прив\'язки до AniTube', index: -1});
            Lampa.Select.show({
                title: 'Який це тайтл на AniTube?',
                items: items,
                onBack: function () { Lampa.Controller.toggle(back); },
                onSelect: function (picked) { Lampa.Controller.toggle(back); followAdd(movie, picked.index >= 0 ? found.candidates[picked.index] : null); }
            });
        });
    }
    // The title of a card on AniTube without the screen: the same names (card, TMDB translations, AniList) and the same ranking as the search.
    // {pick} when one result is clearly the show, {candidates} (best first) when it has to be chosen, {failed} when AniTube did not answer.
    function followResolve(movie, done) {
        var extra = [], waiting = 2;
        function got(list) { extra = extra.concat(list || []); if (--waiting === 0) go(); }
        tmdbTitles(movie, got);
        anilistTitles(movie, got);
        function go() {
            extra = unique(extra);
            var tiers = nameTiers(movie, extra), names = [];
            for (var i = 0; i < 4; i++) [tiers[0], tiers[1]].forEach(function (tier) { if (tier && tier[i] && names.length < 5) names.push(tier[i]); });
            if (names.length < 2 && tiers[2] && tiers[2][0]) names.push(tiers[2][0]);
            if (!names.length) return done({candidates: []});
            var cards = fullNames(movie, extra).map(nameWords).filter(function (c) { return c.length; });
            var year = parseInt(String(movie.release_date || movie.first_air_date || '').slice(0, 4), 10) || 0;
            var shown = [movie.title, movie.name].filter(function (n) { return n && !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(n); })[0] || extra[0] || names[0];
            var pending = names.length, seen = {}, list = [], failures = 0;
            function finish() {
                if (!list.length) return done(failures === names.length ? {failed: true, candidates: []} : {candidates: []});
                list.forEach(function (r) {
                    var parts = String(r.title || '').split(/\s+\/\s+/).map(function (part) { return part.trim(); }).filter(Boolean);
                    if (parts.length < 2) return;
                    r.names = unique((r.names || []).concat(parts));
                    r.title = shortName(pickName(parts, shown));
                });
                var scored = list.map(function (r) { return {r: r, score: titleScore(r.names || [r.title], cards)}; });
                scored.sort(function (x, y) {
                    return (y.score - x.score) || (Math.abs((parseInt(x.r.year, 10) || 0) - year) - Math.abs((parseInt(y.r.year, 10) || 0) - year));
                });
                var top = scored[0].score, next = scored[1] ? scored[1].score : 0;
                if (list.length === 1 || (top >= 11 && next < top * 0.7)) return done({pick: scored[0].r, candidates: []});
                var related = scored.filter(function (e) { return e.score > 0; }).slice(0, 8).map(function (e) { return e.r; });
                done({candidates: related});
            }
            names.forEach(function (query) {
                fetchText('search', query, function (html) {
                    catalog(html).forEach(function (r) { if (!seen[r.url]) { seen[r.url] = true; list.push(r); } });
                    if (--pending === 0) finish();
                }, function () { failures++; if (--pending === 0) finish(); });
            });
        }
    }
    function followCounts(record) {
        if (!record.url) return '';
        var seen = record.seen || {};
        return 'Субтитри: ' + (seen.subs || 0) + ' · Озвучення: ' + (seen.dub || 0) + (record.total ? ' · всього ' + record.total : '');
    }
    function followList() {
        var all = followAll(), ids = Object.keys(all), back = Lampa.Controller.enabled().name;
        if (!ids.length) return Lampa.Noty.show('ДубльUA: список стеження порожній. Натисни зірочку на картці аніме.');
        Lampa.Select.show({
            title: 'Мої стеження (' + ids.length + ')',
            items: ids.map(function (id) { return {title: all[id].title, subtitle: followCounts(all[id]), id: id}; }),
            onBack: function () { Lampa.Controller.toggle(back); },
            onSelect: function (picked) { Lampa.Controller.toggle(back); followMenu(picked.id, back); }
        });
    }
    function followMenu(id, back) {
        var record = followGet(id);
        if (!record) return;
        Lampa.Select.show({
            title: record.title,
            items: [
                {title: 'Відкрити сторінку', act: 'open'},
                record.url ? null : {title: 'Шукати на AniTube знову', subtitle: 'Спробувати знайти тайтл просто зараз', act: 'find'},
                {title: 'Що чекати: ' + FOLLOW_MODES[record.mode], subtitle: 'Змінити: будь-що, субтитри чи озвучення', act: 'mode'},
                {title: 'Прибрати зі стеження', act: 'remove'}
            ].filter(Boolean),
            onBack: function () { Lampa.Controller.toggle(back); followList(); },
            onSelect: function (picked) {
                Lampa.Controller.toggle(back);
                if (picked.act === 'find') {
                    var all = followAll();
                    if (all[id]) { delete all[id].gaveUp; all[id].searchFrom = Date.now(); all[id].next = 0; followSave(all); followChanged(); setTimeout(followRun, 500); }
                } else if (picked.act === 'open') followOpenCard(record);
                else if (picked.act === 'remove') followRemove(id);
                else followModeMenu(id, back);
            }
        });
    }
    function followModeMenu(id, back) {
        var record = followGet(id);
        if (!record) return;
        Lampa.Select.show({
            title: 'Що чекати · ' + record.title,
            items: Object.keys(FOLLOW_MODES).map(function (mode) { return {title: FOLLOW_MODES[mode], selected: record.mode === mode, mode: mode}; }),
            onBack: function () { Lampa.Controller.toggle(back); followMenu(id, back); },
            onSelect: function (picked) {
                Lampa.Controller.toggle(back);
                var all = followAll();
                if (all[id]) { all[id].mode = picked.mode; all[id].t = Date.now(); followSave(all); followSyncSoon(); }
                followMenu(id, back);
            }
        });
    }
    function addTemplates() {
        // Look copied from the UAKino series page. No flex "gap": the TV's old browser ignores it, so spacing is done with margins.
        if (typeof document !== 'undefined' && document.getElementById && document.getElementById('anitube-style')) return;
        $('head').append('<style id="anitube-style">' +
            '.atp{height:100%}.atp__body{padding:1.2em 3em 3em 4.2em}' +
            '.anitube-player .player-panel__next-episode-name,.anitube-player .player-info__error,.anitube-player .value--stat{display:none!important}' +
            '.atp__head{margin-bottom:1em}.atp__title{font-size:2.4em;font-weight:800;line-height:1.1}.atp__meta{margin-top:.35em;opacity:.65;font-size:1.15em}' +
            '.atp__row{display:flex;flex-wrap:wrap;margin-bottom:.4em}' +
            '.atp-chip{display:flex;align-items:center;padding:.6em 1.2em;margin:0 .7em .7em 0;border-radius:2em;background:rgba(255,255,255,.1);font-size:1.15em;font-weight:600;contain:layout style paint}' +
            '.atp-chip--sort svg{display:block;width:2em;height:1.3em}.atp-chip--sort .atp-chip__v{display:none}' +
            '.atp-chip__l{white-space:nowrap}' +
            '.atp-chip__v{display:inline-flex;align-items:center;margin-left:.55em;opacity:.7;font-weight:500;max-width:16em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
            '.atp-icon{display:inline-block;flex-shrink:0;width:.85em;height:.85em;vertical-align:middle}.atp-chip__v .atp-icon{margin-left:.45em}.atp-ep__st .atp-icon{margin-right:.4em}' +
            '.atp-chip__l .atp-icon{width:1em;height:1em;margin-right:.45em}' +
            '.atp-chip--on{background:#1F6FEB;color:#fff}.atp-chip--on .atp-chip__v{opacity:.9}' +
            '.atp-chip.focus{background:#fff;color:#0b0d12}.atp-chip.focus .atp-chip__v{opacity:.75}' +
            '.atp-playback-status{padding:.5em 0;font-size:1.1em;color:#f0cd8c}.atp-playback-status:empty{display:none}' +
            '.atp__list{margin-top:.8em}.atp__note{opacity:.75;font-size:1.15em;padding:.8em 0}' +
            '.atp-ep{display:flex;align-items:stretch;padding:.7em;margin-bottom:.7em;border-radius:1em;background:rgba(255,255,255,.06);border:2px solid transparent;contain:layout style paint}' +
            '.atp-ep__img{position:relative;flex:0 0 13em;height:7.4em;margin-right:1.2em;border-radius:.7em;overflow:hidden;background:linear-gradient(135deg,#1c2230,#10131b)}' +
            '.atp-ep__img img{position:relative;z-index:1;width:100%;height:100%;object-fit:cover;display:block}' +
            '.atp-ep__ph{position:absolute;left:50%;top:50%;width:2.8em;height:2.8em;margin:-1.4em 0 0 -1.4em;opacity:.8}' +
            '.atp-ep__img--has .atp-ep__ph{display:none}' +
            '.atp-ep__num{position:absolute;z-index:2;left:.4em;top:.35em;padding:.1em .45em;border-radius:.38em;background:rgba(11,13,18,.72);color:#fff;font-weight:800;font-size:1.15em;line-height:1.2}' +
            '.atp-ep__num:empty{display:none}' +
            '.atp-ep__bar{position:absolute;z-index:2;left:0;right:0;bottom:0;height:.35em;background:rgba(255,255,255,.25)}.atp-ep__bar i{display:block;height:100%;background:#1F6FEB}' +
            '.atp-ep__body{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center}' +
            '.atp-ep__name{display:flex;align-items:center;flex-wrap:wrap;font-size:1.35em;font-weight:700;line-height:1.2}' +
            '.atp-q{display:inline-block;margin-left:.55em;padding:.12em .48em;border-radius:.42em;font-size:.66em;font-weight:700;letter-spacing:.02em;background:rgba(31,111,235,.24);color:#a6cbff;vertical-align:middle}' +
            '.atp-ep__meta{margin-top:.3em;opacity:.62;font-size:1.05em}' +
            '.atp-ep__date{margin-top:.22em;opacity:.52;font-size:.95em}.atp-ep__date:empty{display:none}' +
            '.atp-ep__descr{margin-top:.3em;opacity:.55;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}' +
            '.atp-ep__st{align-self:center;margin-left:1em;white-space:nowrap;font-weight:700;padding:.35em .85em;border-radius:1.4em;background:rgba(255,255,255,.12)}' +
            '.atp-ep__st--go{background:#1F6FEB;color:#fff}.atp-ep__st--ok{color:#7ddc8a}' +
            '.atp-ep.focus{background:#fff;color:#0b0d12;border-color:rgba(31,111,235,.35)}' +
            '.atp-ep.focus .atp-ep__meta,.atp-ep.focus .atp-ep__date,.atp-ep.focus .atp-ep__descr{opacity:.72}' +
            '.atp-ep.focus .atp-q{background:#1F6FEB;color:#fff}' +
            '.atp-ep.focus .atp-ep__st{background:rgba(0,0,0,.09)}.atp-ep.focus .atp-ep__st--go{background:#1F6FEB;color:#fff}' +
            '.atp-ep.focus .atp-ep__st--ok{color:#157f3d;background:rgba(21,127,61,.15)}' +
            '.atp-skel{display:flex;align-items:stretch;padding:.7em;margin-bottom:.7em;border-radius:1em;background:rgba(255,255,255,.04)}' +
            '.atp-skel__img{flex:0 0 13em;height:7.4em;margin-right:1.2em;border-radius:.7em;background:rgba(255,255,255,.07)}' +
            '.atp-skel__body{flex:1;display:flex;flex-direction:column;justify-content:center}' +
            '.atp-skel__line{height:.95em;border-radius:.4em;background:rgba(255,255,255,.08);margin-bottom:.55em}' +
            '.atp-skel__line--w{width:46%;height:1.15em}.atp-skel__line--m{width:30%}.atp-skel__line--s{width:68%;margin-bottom:0;opacity:.6}' +
            'body.true--mobile .atp__body{padding:.9em 1em 2em}' +
            'body.true--mobile .atp__title{font-size:1.7em}' +
            'body.true--mobile .atp-chip{font-size:.98em;padding:.48em .95em;margin:0 .45em .45em 0}' +
            'body.true--mobile .atp-chip__v{max-width:11em}' +
            'body.true--mobile .atp-ep__img,body.true--mobile .atp-skel__img{flex-basis:8em;height:4.8em;margin-right:.85em}' +
            'body.true--mobile .atp-ep__name{font-size:1.1em}' +
            'body.true--mobile .atp-ep__descr{display:none}' +
            '</style>');
    }
    function versionNotes() {
        var back = Lampa.Controller.enabled().name;
        Lampa.Select.show({
            title: 'ДубльUA · версія ' + VERSION,
            items: [
                {title: 'ДОДАНО', separator: true},
                {title: 'Спільні відмітки «Переглянуто»', subtitle: 'Підтягує прогрес зі стандартного таймлайну Lampa, старих джерел і Kodik; оновлюється одразу після виходу з плеєра.'},
                {title: 'Ручне позначення перегляду (утримання ОК)', subtitle: 'На будь-якій серії можна позначити або зняти «Переглянуто», або відмітити серії 1–N одразу.'},
                {title: 'Заміна збійної серії всюди', subtitle: 'Інший плеєр джерела → UAFilms за TMDB → наступне джерело, включно з автопереходом у плейлисті.'},
                {title: 'Резерв плеєрів Eneyida / Klon UA / BambooUA', subtitle: 'Якщо перший плеєр на сторінці не працює (напр. Ashdi), автоматично відкривається наступний (HDVB).'},
                {title: 'Статус джерел і скелетони завантаження', subtitle: 'У меню «Джерело» видно перевірені джерела, під час автопошуку — пройдений шлях, у Kodik — HUD перемотки.'},
                {title: 'Вибір якості на AniLibria та час перегляду', subtitle: 'Перемикання 1080p/720p/480p в плеєрі; на картці «Продовжити» видно точний час зупинки.'},
                {title: 'ПРИБРАНО', separator: true},
                {title: 'Зайву зірочку на не-аніме картках', subtitle: 'Кнопка стеження не захаращує картки фільмів і звичайних серіалів.'},
                {title: 'Дублювання коду та витоки пам’яті', subtitle: 'Обмежено кеш DoramaUA та історію виборів, прибрано від’єднані DOM-вузли й конфлікт Manifest.plugins.'},
                {title: 'ЗМІНЕНО', separator: true},
                {title: 'Оптимізовано верхнє меню й гортання списку серій', subtitle: 'Прибрано зайві пересканування, переходи, скрол-рефлоу по чипах, маску скролу та повторні хеші; перевірку якості відкладено до зупинки.'},
                {title: 'Поріг «Переглянуто» знижено до 85%', subtitle: 'Серія аніме, зупинена на титрах, тепер надійно позначається переглянутою.'},
                {title: 'Виправлено парсер серій і сезонів', subtitle: 'Розпізнаються російські «1 серия», «[ТВ-2]», субдомени CDN Ashdi/zetvideo та рік на UAflix.'},
                {title: 'Оновлено візуал карток і мобільну верстку', subtitle: 'Стилізовано дату серій, контраст фокусу, бейджі якості, обрізку довгих чипів та заглушки кадрів.'},
                {title: 'У ПРОЦЕСІ', separator: true},
                {title: 'Перевірка бети на телевізорі', subtitle: 'Очікує живого тесту версії ' + VERSION + ' на Samsung Tizen / LG webOS.'}
            ],
            onBack: function () { Lampa.Controller.toggle(back); }
        });
    }
    // Settings → AniTube: address of the home-network helper, only needed on TVs that cannot reach AniTube themselves.
    function addSettings() {
        try {
            if (!Lampa.SettingsApi || Lampa.SettingsApi.getComponent && Lampa.SettingsApi.getComponent('anitube')) return;
            Lampa.SettingsApi.addComponent({component: 'anitube', icon: ICON, name: 'ДубльUA'});
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_auto_source', type: 'trigger', 'default': true},
                field: {name: 'Автоматично переходити до іншого джерела', description: 'Переходить до наступного дозволеного джерела після помилки або 5 секунд очікування на початку пошуку. Можна вибрати джерело вручну.'}
            });
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_best_quality_source', type: 'trigger', 'default': true},
                field: {name: 'Автоматично обирати джерело з найкращою якістю', description: 'Паралельно перевіряє дозволені джерела (до 3 с) і одразу відкриває варіант із найсвіжішою серією та найвищою якістю відео.'}
            });
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {
                    name: 'anitube_quality_voice_mode',
                    type: 'select',
                    values: {
                        anime_quality: 'Для аніме — якість, для решти — озвучення',
                        quality_first: 'Завжди найвища якість',
                        dub_first: 'Завжди спершу озвучення'
                    },
                    'default': 'anime_quality'
                },
                field: {name: 'Пріоритет озвучення та якості', description: 'Визначає, чи може вища якість із субтитрами перебити нижчу якість із озвученням при автовиборі джерела.'}
            });
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_version', type: 'button'},
                field: {name: 'Версія ' + VERSION, description: 'Відкрити список змін цієї версії.'},
                onChange: versionNotes
            });
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_russian', type: 'trigger', 'default': false},
                field: {name: 'Показувати російські джерела', description: 'Вимкнено: лише українські джерела. Увімкнено: додаються AniLibria, Kodik та російські озвучення DoramaUA.'}
            });
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_follow_list', type: 'button'},
                field: {name: 'Мої стеження', description: 'Аніме із зірочкою: скільки серій субтитрів і озвучення вже було, змінити режим або прибрати.'},
                onChange: function () { followList(); }
            });
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_sync_code', type: 'input', values: '', 'default': '', placeholder: 'напр. tolik-anime-2026'},
                field: {name: 'Код синхронізації стежень', description: 'Однаковий код на кількох своїх ТВ робить список «Мої стеження» спільним. Від 6 латинських літер, цифр чи дефісів. Порожньо — список лише на цьому пристрої.'},
                onChange: function () { setTimeout(function () { followSync(true); }, 300); }
            });
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_sync_now', type: 'button'},
                field: {name: 'Синхронізувати стеження зараз', description: 'Звичайно це відбувається саме: при запуску, після кожної зірочки й раз на 30 хвилин.'},
                onChange: function () { followSync(true); }
            });
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_reset', type: 'button'},
                field: {name: 'Забути запам\'ятовані вибори', description: 'Ручні назви пошуку, вибраний тайтл, озвучення й джерело для всіх карток. Пошук почнеться з нуля.'},
                onChange: function () {
                    Lampa.Storage.set('anitube_choice', {});
                    Lampa.Noty.show('ДубльUA: збережені вибори скинуто');
                }
            });
            Lampa.SettingsApi.addParam({component: 'anitube', param: {name: 'anitube_uafix_title', type: 'title'}, field: {name: 'UAflix — акаунт'}});
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_uafix_login', type: 'input', values: '', 'default': '', placeholder: 'логін'},
                field: {name: 'Логін', description: 'Потрібен для серій UAflix на Samsung (Tizen), LG (webOS) і в браузері: без входу там лише трейлер. Реєстрація безкоштовна на uafix.net'},
                onChange: function () { if (stored('anitube_uafix_login') && stored('anitube_uafix_pass')) uafixLoginWithNotice(); }
            });
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_uafix_pass', type: 'input', values: '', 'default': '', placeholder: 'пароль'},
                field: {name: 'Пароль'},
                onChange: function () { if (stored('anitube_uafix_login') && stored('anitube_uafix_pass')) uafixLoginWithNotice(); },
                onRender: function (item) { item.toggleClass('hide', !!uafixCookie()); }
            });
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_uafix_enter', type: 'button'},
                field: {name: 'Увійти', description: 'Вхід не виконано'},
                onRender: function (item) {
                    item.find('.settings-param__name').text(uafixCookie() ? 'Вийти' : 'Увійти');
                    item.find('.settings-param__descr').text(uafixStatus());
                },
                onChange: function () { if (uafixCookie()) uafixLogout(); else uafixLoginWithNotice(); }
            });
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_source_priority', type: 'button'},
                field: {name: 'Пріоритетність джерел', description: 'Налаштуй порядок пошуку для фільмів, серіалів, аніме й дорам.'},
                onChange: sourcePrioritySettings
            });
            Lampa.SettingsApi.addParam({
                component: 'anitube',
                param: {name: 'anitube_sources', type: 'button'},
                field: {name: 'Показати / сховати джерела', description: 'Вибери джерела для меню й автоматичного пошуку. Збережені вибори не видаляються.'},
                onChange: sourceSettings
            });
        } catch (e) {}
    }
    function addCardButton(event) {
        if (!event.object || !event.object.activity) return;
        var root = event.object.activity.render();
        var movie = event.data && event.data.movie;
        if (!movie || root.find('.anitube-card-button').length) return;

        var button = $('<div class="full-start__button selector view--anitube anitube-card-button">' + ICON + '<span>ДубльUA</span></div>');
        button.on('hover:enter', function () { open(movie); });

        // Match established Lampa online plugins: attach to the card's torrent button.
        var anchor = root.find('.view--torrent').first();
        if (anchor.length) anchor.after(button);
        else {
            var buttons = root.find('.full-start-new__buttons, .full-start__buttons').first();
            if (buttons.length) buttons.append(button);
        }
        // The star next to it: shown only for anime cards (or already followed titles) so movies/series stay clean.
        if (movie.id && (looksLikeAnime(movie) || followGet(movie.id))) {
            var star = $('<div class="full-start__button selector anitube-follow-button"></div>');
            followPaint(star, movie);
            followButtons.push([star, movie]);
            if (followButtons.length > 30) followButtons.shift();
            star.on('hover:enter', function () { followToggleCard(movie); });
            // The new card gathers buttons of its hidden container into the "Watch" menu; the star belongs in the visible
            // row of round buttons, before "⋯". The old card has one row, so it simply follows the AniTube button.
            var row = root.find('.full-start-new__buttons').first();
            if (row.length) {
                var more = row.children('.button--options').first();
                if (more.length) more.before(star); else row.append(star);
            } else button.after(star);
        }
    }
    function registerManifest(entry) {
        if (!window.Lampa || !Lampa.Manifest) return;
        var current = Lampa.Manifest.plugins;
        if (Array.isArray(current)) {
            if (!current.some(function (p) { return p && p.name === entry.name; })) current.push(entry);
        } else if (current && typeof current === 'object' && current.name && current.name !== entry.name) {
            Lampa.Manifest.plugins = [current, entry];
        } else {
            Lampa.Manifest.plugins = entry;
        }
    }
    function start() {
        if (window.plugin_anitube_prototype_ready) return;
        window.plugin_anitube_prototype_ready = true;
        clearRemovedSettings();
        restoreMoonPlayer();
        addTemplates();
        addSettings();
        followStart();
        // Registered up front so Lampa can restore the screen after a restart.
        Lampa.Component.add(COMPONENT, component);
        Lampa.Listener.follow('full', function (event) {
            if (event.type === 'complite') addCardButton(event);
        });
        registerManifest({
            type: 'video',
            version: VERSION,
            name: 'ДубльUA',
            description: 'Українські озвучення, субтитри та серії з AniTube, AnimeOn, UAFilms, UAflix, Eneyida, Klon UA та інших',
            onContextMenu: function () {
                return {name: 'ДубльUA', description: 'Пошук озвучень і субтитрів у кількох джерелах'};
            },
            onContextLauch: function (movie) {
                open(movie);
            }
        });
    }
    // Lampa loads plugins after its API is available; register immediately as Online_Mod does.
    start();
}());
