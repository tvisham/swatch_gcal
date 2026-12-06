/** The "My themes" card: saved themes (apply, rename, duplicate, delete with undo), unsaved-changes bar, and the built-in presets. */
import { useState } from 'react';
import type { Library, SavedTheme } from '../lib/library';
import type { Preset } from '../lib/presets';

type Props = {
  lib: Library;
  /** The look in use differs from the saved theme it came from. */
  dirty: boolean;
  /** Name suggested for "Save as new". */
  suggestedName: string;
  presets: Preset[];
  /** Preset id -> thumbnail. */
  presetThumbs: Record<string, string>;
  busy: boolean;
  /** Last deleted theme, while it can be undone. */
  undo: { name: string } | null;
  onUndo: () => void;
  onApply: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onSave: () => void;
  onSaveAsNew: (name: string) => void;
  onApplyPreset: (p: Preset) => void;
  onDuplicatePreset: (p: Preset) => void;
};

const edited = (t: number) =>
  t
    ? `Edited ${new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
    : '';

function Thumb({ src, label }: { src: string; label: string }) {
  return src ? (
    <img className="theme-thumb" src={src} alt={`Preview of ${label}`} />
  ) : (
    <div className="theme-thumb empty" aria-label={`No preview of ${label} yet`} />
  );
}

function ThemeTile({
  saved,
  active,
  busy,
  onApply,
  onRename,
  onDuplicate,
  onDelete,
}: {
  saved: SavedTheme;
  active: boolean;
  busy: boolean;
  onApply: () => void;
  onRename: (name: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(saved.name);
  const [confirming, setConfirming] = useState(false);

  const finishRename = () => {
    setRenaming(false);
    if (draft.trim() && draft !== saved.name) onRename(draft);
    else setDraft(saved.name);
  };

  return (
    <li className={`theme-tile${active ? ' is-active' : ''}`}>
      <Thumb src={saved.thumb} label={saved.name} />
      {renaming ? (
        <input
          className="rename"
          value={draft}
          maxLength={60}
          autoFocus
          aria-label="Theme name"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={finishRename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') finishRename();
            if (e.key === 'Escape') {
              setDraft(saved.name);
              setRenaming(false);
            }
          }}
        />
      ) : (
        <b className="theme-name" title={saved.name}>
          {saved.name}
        </b>
      )}
      <small className="muted">{active ? 'In use' : edited(saved.updated)}</small>
      {confirming ? (
        <div
          className="tile-actions confirm"
          role="alertdialog"
          aria-label={`Delete ${saved.name}?`}
        >
          <span>Delete?</span>
          <button
            className="danger"
            onClick={() => {
              setConfirming(false);
              onDelete();
            }}
          >
            Delete
          </button>
          <button onClick={() => setConfirming(false)}>Cancel</button>
        </div>
      ) : (
        <div className="tile-actions">
          <button className="primary" disabled={busy || active} onClick={onApply}>
            Apply
          </button>
          <button
            disabled={busy}
            onClick={() => {
              setDraft(saved.name);
              setRenaming(true);
            }}
          >
            Rename
          </button>
          <button disabled={busy} onClick={onDuplicate}>
            Duplicate
          </button>
          <button className="danger" disabled={busy} onClick={() => setConfirming(true)}>
            Delete
          </button>
        </div>
      )}
    </li>
  );
}

export function MyThemesCard(props: Props) {
  const { lib, dirty, busy } = props;
  const [naming, setNaming] = useState<string | null>(null);
  const activeName = lib.activeId ? lib.themes[lib.activeId]?.name : null;

  const saveAsNewForm =
    naming !== null ? (
      <form
        className="save-as"
        onSubmit={(e) => {
          e.preventDefault();
          props.onSaveAsNew(naming);
          setNaming(null);
        }}
      >
        <input
          value={naming}
          maxLength={60}
          autoFocus
          aria-label="Name for the new theme"
          onChange={(e) => setNaming(e.target.value)}
        />
        <button className="primary" type="submit" disabled={busy || !naming.trim()}>
          Save
        </button>
        <button type="button" onClick={() => setNaming(null)}>
          Cancel
        </button>
      </form>
    ) : null;

  return (
    <section className="card themes-card">
      <div className="card-head">
        <h2>My themes</h2>
        {naming === null && (
          <button disabled={busy} onClick={() => setNaming(props.suggestedName)}>
            Save as new
          </button>
        )}
      </div>

      {dirty && activeName && naming === null && (
        <div className="unsaved" role="status">
          <span>
            Unsaved changes to <b>{activeName}</b>
          </span>
          <button className="primary" disabled={busy} onClick={props.onSave}>
            Save
          </button>
          <button disabled={busy} onClick={() => setNaming(props.suggestedName)}>
            Save as new
          </button>
        </div>
      )}
      {saveAsNewForm}

      {props.undo && (
        <div className="undo" role="status">
          <span>
            Deleted <b>{props.undo.name}</b>.
          </span>
          <button className="link" onClick={props.onUndo}>
            Undo
          </button>
        </div>
      )}

      {lib.order.length === 0 ? (
        <p className="muted small">
          Nothing saved yet. "Save as new" keeps the current look (photo, colors, calendar pictures
          and event style) so you can switch back to it in one click.
        </p>
      ) : (
        <ul className="theme-grid">
          {lib.order.map((id) => (
            <ThemeTile
              key={id}
              saved={lib.themes[id]}
              active={lib.activeId === id}
              busy={busy}
              onApply={() => props.onApply(id)}
              onRename={(name) => props.onRename(id, name)}
              onDuplicate={() => props.onDuplicate(id)}
              onDelete={() => props.onDelete(id)}
            />
          ))}
        </ul>
      )}

      <h3>Presets</h3>
      <p className="muted small">
        Built-in looks. Apply one, or duplicate it into My themes to make it yours.
      </p>
      <ul className="theme-grid presets">
        {props.presets.map((p) => (
          <li key={p.id} className="theme-tile preset">
            <Thumb src={props.presetThumbs[p.id] ?? ''} label={p.name} />
            <b className="theme-name">{p.name}</b>
            <small className="muted">Preset</small>
            <div className="tile-actions">
              <button className="primary" disabled={busy} onClick={() => props.onApplyPreset(p)}>
                Apply
              </button>
              <button disabled={busy} onClick={() => props.onDuplicatePreset(p)}>
                Duplicate
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
