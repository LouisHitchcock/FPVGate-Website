// Interactive board wiring picker (docs.html#hardware).
// Board pages live in wiring/*.md and are kept in sync with the FPVGate
// repository's docs/wiring/*.md. Diagrams in wiring/diagrams/ are byte-identical
// copies of docs/wiring/diagrams/*.svg (pins from lib/CONFIG/config.h, v1.9.1).
const boards = [
    { value: 'seeedxiaos3', group: 'Recommended DIY boards', label: 'Seeed Studio XIAO ESP32S3 + RX5808 (DIY)', file: 'Seeed-XIAO-ESP32S3.md', diagram: 'xiao-s3-rx5808.svg' },
    { value: 'xiaoc5mk', group: 'Recommended DIY boards', label: 'Seeed Studio XIAO ESP32S3 + ESP32-C5 (DIY)', file: 'XIAO-ESP32S3-C5MK.md', diagram: 'xiao-s3-c5mk.svg' },
    { value: 'esp32s3', group: 'Recommended DIY boards', label: 'ESP32-S3-DevKitC-1 (8MB) + RX5808 or C5', file: 'ESP32-S3-DevKitC-1.md', diagram: 'devkitc1-rx5808-c5mk.svg' },
    { value: 'waveshares3eth', group: 'Recommended DIY boards', label: 'Waveshare ESP32-S3-ETH (Ethernet) + RX5808 or C5', file: 'Waveshare-ESP32-S3-ETH.md', diagram: 'waveshare-s3-eth-c5mk.svg' },
    { value: 'xiaos3plus', group: 'Community targets (expert mode)', label: 'XIAO ESP32S3 Plus (16MB)', file: 'XIAO-ESP32S3-Plus.md', diagram: 'xiao-s3-rx5808.svg' },
    { value: 'esp32s3supermini', group: 'Community targets (expert mode)', label: 'ESP32-S3 Super Mini (4MB)', file: 'ESP32-S3-SuperMini.md', diagram: 'supermini-rx5808.svg' },
    { value: 'lilygo', group: 'Community targets (expert mode)', label: 'LilyGO T-Energy S3', file: 'LilyGO-T-Energy-S3.md', diagram: 'lilygo-tenergy-s3.svg' },
    { value: 'wavesharelcd2', group: 'Community targets (expert mode)', label: 'Waveshare ESP32-S3-LCD-2', file: 'Waveshare-ESP32-S3-LCD-2.md', diagram: 'waveshare-s3-lcd2.svg' }
];

let currentBoard = 'seeedxiaos3';

function escapeHTML(text) {
    return String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function initWiringDiagram() {
    const container = document.getElementById('wiring-diagram-container');
    if (!container) return;

    const fromHash = boards.find(b => location.hash === '#wiring-' + b.value);
    if (fromHash) currentBoard = fromHash.value;

    const groups = [...new Set(boards.map(b => b.group))];
    container.innerHTML = `
        <div class="board-selector">
            <label for="board-select"><strong>Select your board:</strong></label>
            <select id="board-select" class="board-dropdown">
                ${groups.map(g => `<optgroup label="${escapeHTML(g)}">${boards.filter(b => b.group === g).map(board =>
                    `<option value="${board.value}"${board.value === currentBoard ? ' selected' : ''}>${escapeHTML(board.label)}</option>`).join('')}</optgroup>`).join('')}
            </select>
        </div>
        <div id="wiring-content" class="wiring-content" aria-live="polite"></div>
    `;

    document.getElementById('board-select').addEventListener('change', (e) => {
        currentBoard = e.target.value;
        loadWiringDiagram(currentBoard);
    });

    loadWiringDiagram(currentBoard);
}

async function loadWiringDiagram(boardValue) {
    const board = boards.find(b => b.value === boardValue);
    if (!board) return;
    const contentDiv = document.getElementById('wiring-content');
    contentDiv.innerHTML = '<p>Loading wiring diagram...</p>';
    try {
        const response = await fetch(`wiring/${board.file}`, { cache: 'no-cache' });
        if (!response.ok) throw new Error('Failed to load wiring diagram');
        contentDiv.innerHTML = convertMarkdownToHTML(await response.text());
    } catch (error) {
        console.error('Error loading wiring diagram:', error);
        contentDiv.innerHTML = `<p class="error">Could not load the wiring page. <a href="wiring/diagrams/${board.diagram}">Open the ${escapeHTML(board.label)} diagram</a> instead.</p>`;
    }
}

// Inline markdown: code, images, links, bold. Image paths are relative to wiring/.
function inline(text) {
    const codes = [];
    let html = escapeHTML(text).replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    html = html.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => {
        const url = /^[a-z]+:/i.test(src) ? src : `wiring/${src}`;
        return `<a class="wiring-diagram" href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${alt}" loading="lazy"></a>`;
    });
    html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) => {
        // Relative links (e.g. diagrams/x.svg) are relative to wiring/, like images.
        const url = /^([a-z]+:|#|\/)/i.test(href) ? href : `wiring/${href}`;
        return `<a href="${url}"${/^https?:/i.test(href) ? ' target="_blank" rel="noopener"' : ''}>${label}</a>`;
    });
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:]|$)/g, '$1<em>$2</em>');
    return html.replace(/\u0000(\d+)\u0000/g, (m, i) => `<code>${codes[+i]}</code>`);
}

function cells(row) {
    return row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
}

// Line-based markdown converter for the wiring pages (headings, paragraphs,
// lists, tables, fenced code and images).
function convertMarkdownToHTML(markdown) {
    const lines = markdown.replace(/\r/g, '').split('\n');
    const out = [];
    let para = [], list = null;
    const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
    const flushList = () => { if (list) { out.push(`<ul>${list.map(li => `<li>${inline(li)}</li>`).join('')}</ul>`); list = null; } };
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (/^```/.test(line)) {
            flushPara(); flushList();
            const code = [];
            for (i++; i < lines.length && !/^```/.test(lines[i]); i++) code.push(lines[i]);
            out.push(`<pre><code>${escapeHTML(code.join('\n'))}</code></pre>`);
            continue;
        }
        const heading = line.match(/^(#{1,3})\s+(.*)$/);
        if (heading) {
            flushPara(); flushList();
            const level = heading[1].length + 2; // board pages sit inside an H2 section
            out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
            continue;
        }
        if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
            flushPara(); flushList();
            const head = cells(line);
            const rows = [];
            for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
            i--;
            const blankHead = head.every(c => !c);
            out.push(`<div class="wiring-table-scroll"><table>${blankHead ? '' : `<thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead>`}<tbody>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
            continue;
        }
        const item = line.match(/^[-*]\s+(.*)$/);
        if (item) { flushPara(); (list = list || []).push(item[1]); continue; }
        if (list && /^\s{2,}\S/.test(line)) { list[list.length - 1] += ' ' + line.trim(); continue; }
        if (!line.trim()) { flushPara(); flushList(); continue; }
        flushList();
        para.push(line.trim());
    }
    flushPara(); flushList();
    return out.join('\n');
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWiringDiagram);
} else {
    initWiringDiagram();
}
