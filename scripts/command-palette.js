// Desktop VS Code injects this script into the workbench through Custom CSS and JS Loader.
// Keep all state private. VS Code still handles scrolling, focus and keyboard input.
(() => {
    'use strict';

    const CONFIG = {
        historyRows: 5,       // Keep the CSS indices 0–4 in sync.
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

        // Treat quotes and whitespace alone as empty without editing the search query.
        function getSearchField() {
            return picker.querySelector('.quick-input-filter :is(input, textarea)');
        }

        function isEmptyQuery(field) {
            return field?.value.replace(/"/g, '').trim() === '';
        }

        // Quick Open and the Command Palette share a widget. Read the actual
        // value because deleting ">" often reuses the same input and list.
        function syncHistory() {
            const field = getSearchField();
            const empty = isEmptyQuery(field) && !picker.matches('.no-drag, .quick-input-widget-overlay');
            const fileMode = empty && rows && (
                /search files|go to file/i.test(field.placeholder + ' ' + field.getAttribute('aria-label')) ||
                rows.querySelector('.codicon-split-horizontal, .codicon-split-vertical, .dirty-anything, [aria-label*="Remove from Recently Opened" i]')
            );
            picker.toggleAttribute('data-file-history', Boolean(fileMode));
            if (fileMode) {
                const height = CONFIG.historyRows * rowHeight + 'px';
                if (picker.style.getPropertyValue('--file-history-height') !== height) {
                    picker.style.setProperty('--file-history-height', height);
                }
            }
        }

        picker.addEventListener('input', () => { syncHistory(); updateFade(); }, true);
        picker.addEventListener('focusin', syncHistory, true);

        // Keep Monaco from scrolling behind the preview. Typing restores native input.
        function isPreview() {
            return picker.hasAttribute('data-file-history') && list && isEmptyQuery(getSearchField());
        }

        function block(event) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }

        picker.addEventListener('wheel', event => {
            if (isPreview() && !event.ctrlKey && !event.metaKey) block(event);
        }, { capture: true, passive: false });

        // Use the focused logical row rather than the order of recycled DOM nodes.
        picker.addEventListener('keydown', event => {
            if (!isPreview() || event.isComposing || event.altKey) return;
            const active = rows.querySelector('.monaco-list-row.focused') ||
                rows.querySelector('.monaco-list-row[aria-selected="true"]');
            const index = Number(active?.dataset.index ?? -1);
            const last = CONFIG.historyRows - 1;
            const cycle = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p';
            const forward = event.key === 'ArrowDown' || (cycle && !event.shiftKey);
            const backward = event.key === 'ArrowUp' || (cycle && event.shiftKey);
            if ((forward && index >= last) || (backward && index <= 0) ||
                ['PageDown', 'PageUp', 'End', 'Home'].includes(event.key) ||
                (index > last && event.key === 'Enter')) block(event);
        }, true);

        function setProgress(property, fraction) {
            const value = smoothstep(fraction).toFixed(4);
            if (list.style.getPropertyValue(property) !== value) {
                list.style.setProperty(property, value);
            }
        }

        // Apply the initial mask before paint, even if results arrive asynchronously.
        // On the first scroll, restore the duration inherited from variables.css.
        let previousOffset = null;
        function resetFadeTiming() {
            previousOffset = null;
            list?.style.setProperty('--palette-fade-duration', '0ms');
        }

        function updateFade() {
            if (!list || !rows) return;
            if (picker.hasAttribute('data-file-history')) {
                resetFadeTiming();
                setProgress(progressProperty, 0);
                setProgress(bottomProperty, 0);
                return;
            }
            // Monaco positions a virtual list using a negative top offset.
            // Count all results via its virtual height, including unrendered rows.
            const offset = Math.max(0, -parseFloat(rows.style.top) || 0);
            if (!viewportHeight) {
                resetFadeTiming();
            } else {
                if (previousOffset !== null && offset !== previousOffset) {
                    list.style.removeProperty('--palette-fade-duration');
                }
                previousOffset = offset;
            }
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
            syncHistory();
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
            list?.style.removeProperty('--palette-fade-duration');
            list?.style.removeProperty(bottomProperty);
            list?.style.removeProperty(progressProperty);
            rows = next;
            list = rows?.closest('.monaco-list');
            viewport = rows?.closest('.monaco-scrollable-element') || list;
            if (!list) return;
            resetFadeTiming();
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
            syncHistory();
        });
        structureObserver.observe(picker, {
            childList: true, subtree: true, attributes: true,
            attributeFilter: ['placeholder', 'aria-label', 'hidden']
        });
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
