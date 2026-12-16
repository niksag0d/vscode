// Desktop VS Code injects this script into the workbench through Custom CSS and JS Loader.
// Keep all state private. VS Code still handles scrolling, focus and keyboard input.
(() => {
    'use strict';

    const CONFIG = {
        fadeRows: 2,           // Full shadow after two standard rows have scrolled past.
        fallbackRowHeight: 22 // CSS pixels, used only before Monaco has measured a row.
    };

    const SELECTORS = {
        picker: '.monaco-workbench .quick-input-widget',
        rows: '.quick-input-list .monaco-list .monaco-list-rows',
        firstRow: '.monaco-list-row[data-index="0"]',
        row: '.monaco-list-row'
    };
    const progressProperty = '--palette-scroll-progress';
    const bottomProperty = '--palette-bottom-progress';
    const attached = new WeakSet();

    // Ease in and out at the ends. Half the scroll distance gives half the shadow.
    function smoothstep(fraction) {
        const t = Math.max(0, Math.min(1, fraction));
        return t * t * (3 - 2 * t);
    }

    function watchPicker(picker) {
        if (attached.has(picker)) return;
        attached.add(picker);

        let rows = null;
        let list = null;
        let rowHeight = CONFIG.fallbackRowHeight;

        let viewport = null;
        let viewportHeight = 0;
        let contentHeight = 0;

        function setProgress(property, fraction) {
            const value = smoothstep(fraction).toFixed(4);
            if (list.style.getPropertyValue(property) !== value) {
                list.style.setProperty(property, value);
            }
        }

        function updateFade() {
            if (!list || !rows) return;
            // Monaco positions a virtual list using a negative top offset.
            // Count all results via its virtual height, including unrendered rows.
            const offset = Math.max(0, -parseFloat(rows.style.top) || 0);
            const total = parseFloat(rows.style.height) || contentHeight;
            const range = Math.max(0, total - viewportHeight);
            const distance = Math.max(1, CONFIG.fadeRows * rowHeight);
            // The top edge depends only on the scroll offset, even during layout.
            setProgress(progressProperty, offset / distance);
            const remaining = viewportHeight > 0 ? Math.max(0, range - offset) : 0;
            setProgress(bottomProperty, remaining / distance);
        }

        // Recompute geometry on resize and filtering, avoiding a forced layout
        // read on every scroll tick. Short lists have no shadows.
        function measureViewport() {
            if (!rows || !viewport) return;
            // Monaco's inner scroller can be as tall as every result combined.
            // The outer list clips it to max-height. Use the smaller visible box.
            viewportHeight = Math.min(list.clientHeight, viewport.clientHeight);
            contentHeight = rows.offsetHeight;
            measureRows();
            updateFade();
        }

        const resizeObserver = new ResizeObserver(measureViewport);

        function measureRows() {
            // The first item may be recycled when it scrolls out of view.
            // Prefer the inline height to avoid a layout read on every scroll tick.
            const row = rows.querySelector(SELECTORS.firstRow) || rows.querySelector(SELECTORS.row);
            rowHeight = parseFloat(row?.style.height) || row?.offsetHeight || CONFIG.fallbackRowHeight;
        }

        const scrollObserver = new MutationObserver(records => {
            if (records.some(record => record.type === 'childList')) measureRows();
            updateFade();
        });

        function bindRows() {
            const next = picker.querySelector(SELECTORS.rows);
            if (rows === next) return;

            // A picker can replace its list when the provider or query changes.
            scrollObserver.disconnect();
            resizeObserver.disconnect();
            list?.style.removeProperty(bottomProperty);
            list?.style.removeProperty(progressProperty);
            rows = next;
            list = rows?.closest('.monaco-list');
            viewport = rows?.closest('.monaco-scrollable-element') || list;
            if (!list) return;
            resizeObserver.observe(list);
            resizeObserver.observe(viewport);
            resizeObserver.observe(rows);

            scrollObserver.observe(rows, {
                attributes: true,
                attributeFilter: ['style'],
                childList: true
            });
            measureViewport();
        }

        // Watch only this picker for a late or replacement row container.
        // Recycled row contents do not require a new search while it is still attached.
        const structureObserver = new MutationObserver(() => {
            if (!rows || !picker.contains(rows)) bindRows();
        });
        structureObserver.observe(picker, { childList: true, subtree: true });
        bindRows();
    }

    // Some pickers are created lazily. Listen for focus instead of observing every
    // change in the editor, Explorer and terminal. Also handle an already open picker.
    document.addEventListener('focusin', event => {
        const picker = event.target.closest?.(SELECTORS.picker);
        if (picker) watchPicker(picker);
    }, true);
    document.querySelectorAll(SELECTORS.picker).forEach(watchPicker);
})();

// A click on the workbench's ::after backdrop targets the workbench itself.
// Keep focus in Quick Input until the complete click has landed on the backdrop.
// Otherwise the picker can disappear on mousedown and expose tools to mouseup.
(() => {
    'use strict';

    function handleBackdrop(event) {
        const root = event.target;
        if (!root.matches?.('.monaco-workbench')) return;

        const focused = document.activeElement;
        const picker = focused?.closest('.quick-input-widget:not(.quick-input-widget-overlay, .no-drag)');
        if (!picker || picker.closest('.monaco-workbench') !== root) return;

        event.preventDefault();
        event.stopImmediatePropagation();

        // Let VS Code close the picker through its normal focus-loss handler.
        // Never set display:none ourselves, which would leave Quick Input active.
        if (event.type === 'click' && event.button === 0) focused.blur();
    }

    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'contextmenu']) {
        window.addEventListener(type, handleBackdrop, true);
    }
})();
