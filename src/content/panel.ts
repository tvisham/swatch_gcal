/**
 * The small Swatch panel on the calendar page: the palette (drag a color onto an event or a
 * calendar's checkbox in the sidebar to reassign it), Shuffle, and the on/off switch.
 * Lives in a closed shadow root so Google's styles and Swatch's styles never mix.
 */
import { calendarAt } from './recolor';
import { PANEL_HOST_ID } from './shared';

export type PanelState = {
  palette: string[];
  /** false after "Back to Google default". */
  enabled: boolean;
};

export type PanelActions = {
  /** A palette color was dropped on a calendar (Google color `key`). */
  onAssign: (key: string, hex: string) => void;
  onShuffle: () => void;
  onToggle: () => void;
};

const DRAG_TYPE = 'application/x-swatch-color';
const OPEN_KEY = 'panelOpen';

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.wrap {
  position: fixed; left: 16px; bottom: 16px; z-index: 2147483000;
  font: 13px/1.3 system-ui, sans-serif; color: #1f1f1f;
}
.fab {
  width: 40px; height: 40px; border-radius: 50%; border: 2px solid #fff; cursor: pointer;
  box-shadow: 0 2px 8px rgb(0 0 0 / 0.3); background: var(--ring, #ccc);
}
.card {
  display: grid; gap: 10px; width: 248px; padding: 12px; border-radius: 14px;
  background: #fff; box-shadow: 0 4px 18px rgb(0 0 0 / 0.25);
}
.head { display: flex; align-items: center; justify-content: space-between; }
.head b { font-size: 14px; }
.close { border: 0; background: none; font-size: 18px; line-height: 1; cursor: pointer; color: #5f6368; }
.swatches { display: flex; flex-wrap: wrap; gap: 6px; }
.sw {
  width: 26px; height: 26px; border-radius: 50%; cursor: grab;
  border: 1px solid rgb(0 0 0 / 0.15);
}
.sw:active { cursor: grabbing; }
.hint { margin: 0; color: #5f6368; font-size: 12px; }
.row { display: flex; gap: 6px; }
button.act {
  flex: 1; font: inherit; padding: 7px 10px; border-radius: 999px; cursor: pointer;
  border: 1px solid #dadce0; background: #fff; color: #1f1f1f;
}
button.act.primary { background: #2f5d50; border-color: #2f5d50; color: #fff; }
button:focus-visible { outline: 2px solid #2f5d50; outline-offset: 2px; }
.target {
  position: fixed; pointer-events: none; border: 3px solid #2f5d50; border-radius: 8px;
  box-shadow: 0 0 0 3px rgb(255 255 255 / 0.8); display: none; z-index: 2147483001;
}
`;

export class Panel {
  private host: HTMLDivElement;
  private root: ShadowRoot;
  private state: PanelState = { palette: [], enabled: true };
  private open = false;
  private target: HTMLDivElement;

  constructor(private readonly actions: PanelActions) {
    document.getElementById(PANEL_HOST_ID)?.remove(); // left by a previous copy of this script
    this.host = document.createElement('div');
    this.host.id = PANEL_HOST_ID;
    this.root = this.host.attachShadow({ mode: 'closed' });
    this.target = document.createElement('div');
    this.target.className = 'target';
    document.addEventListener('dragover', this.onDragOver, true);
    document.addEventListener('drop', this.onDrop, true);
    document.addEventListener('dragend', this.hideTarget, true);
    chrome.storage.local.get(OPEN_KEY).then(
      (r) => {
        this.open = r[OPEN_KEY] === true;
        this.render();
      },
      () => {},
    );
  }

  update(state: PanelState): void {
    this.state = state;
    if (!this.host.isConnected) document.documentElement.append(this.host);
    this.render();
  }

  /** Removes the panel and its listeners. */
  destroy(): void {
    document.removeEventListener('dragover', this.onDragOver, true);
    document.removeEventListener('drop', this.onDrop, true);
    document.removeEventListener('dragend', this.hideTarget, true);
    this.host.remove();
  }

  private setOpen(open: boolean): void {
    this.open = open;
    chrome.storage.local.set({ [OPEN_KEY]: open }).catch(() => {});
    this.render();
  }

  private render(): void {
    const { palette, enabled } = this.state;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    const style = el('style');
    style.textContent = CSS;
    const wrap = el('div', 'wrap');

    if (!this.open) {
      const fab = el('button', 'fab');
      fab.title = 'Swatch';
      fab.setAttribute('aria-label', 'Open Swatch');
      const ring = palette.length
        ? `conic-gradient(${palette.map((c, i) => `${c} ${(i / palette.length) * 360}deg ${((i + 1) / palette.length) * 360}deg`).join(', ')})`
        : '#dadce0';
      fab.style.setProperty('--ring', ring);
      fab.onclick = () => this.setOpen(true);
      wrap.append(fab);
    } else {
      const card = el('div', 'card');
      const head = el('div', 'head');
      const close = el('button', 'close', '×');
      close.setAttribute('aria-label', 'Close Swatch panel');
      close.onclick = () => this.setOpen(false);
      head.append(el('b', '', 'Swatch'), close);
      card.append(head);

      if (enabled && palette.length) {
        const list = el('div', 'swatches');
        for (const hex of palette) {
          const sw = el('span', 'sw');
          sw.style.background = hex;
          sw.title = `${hex}: drag onto an event or a calendar's checkbox`;
          sw.draggable = true;
          sw.ondragstart = (e) => {
            e.dataTransfer?.setData(DRAG_TYPE, hex);
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
          };
          list.append(sw);
        }
        card.append(list, el('p', 'hint', "Drag a color onto an event or a calendar's checkbox."));
        const row = el('div', 'row');
        const shuffle = el('button', 'act', 'Shuffle');
        shuffle.onclick = () => this.actions.onShuffle();
        row.append(shuffle);
        card.append(row);
      } else if (enabled) {
        card.append(
          el(
            'p',
            'hint',
            'No colors yet. Open the Swatch theme editor (toolbar icon) to pick some.',
          ),
        );
      }
      const toggle = el(
        'button',
        enabled ? 'act' : 'act primary',
        enabled ? 'Back to Google default' : 'Apply my theme',
      );
      toggle.onclick = () => this.actions.onToggle();
      card.append(toggle);
      wrap.append(card);
    }
    this.root.replaceChildren(style, wrap, this.target);
  }

  // ---- Drag and drop ---------------------------------------------------------------------

  private isOurDrag(e: DragEvent): boolean {
    return Boolean(e.dataTransfer?.types.includes(DRAG_TYPE));
  }

  private onDragOver = (e: DragEvent): void => {
    if (!this.isOurDrag(e)) return;
    const hit = calendarAt(e.target as Element | null);
    if (!hit) {
      this.hideTarget();
      return;
    }
    e.preventDefault(); // allow the drop
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    const r = hit.el.getBoundingClientRect();
    Object.assign(this.target.style, {
      display: 'block',
      left: `${r.left - 3}px`,
      top: `${r.top - 3}px`,
      width: `${r.width + 6}px`,
      height: `${r.height + 6}px`,
    });
  };

  private onDrop = (e: DragEvent): void => {
    if (!this.isOurDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    this.hideTarget();
    const hex = e.dataTransfer?.getData(DRAG_TYPE) ?? '';
    const hit = calendarAt(e.target as Element | null);
    if (hit && /^#[0-9a-f]{6}$/i.test(hex)) this.actions.onAssign(hit.key, hex.toLowerCase());
  };

  private hideTarget = (): void => {
    this.target.style.display = 'none';
  };
}
