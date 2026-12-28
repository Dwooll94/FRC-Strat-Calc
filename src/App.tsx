import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppState, GameConfig, RobotStrategy, ScoringTarget } from './types';
import { makeState, migrate, newRobot, uid } from './presets';
import { simulate } from './sim';
import { GameEditor } from './components/GameEditor';
import { RobotEditor } from './components/RobotEditor';
import { ScoreChart } from './components/ScoreChart';
import { Playback, ResultsTable } from './components/Results';
import { FieldMap } from './components/FieldMap';
import { MatchView, defaultMatch } from './components/MatchView';

const STORAGE_KEY = 'frc-strat-calc:v1';
const MAX_ROBOTS = 8;

function load(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const s = JSON.parse(raw) as AppState;
      if (s?.game?.targets && Array.isArray(s.robots)) return migrate(s);
    }
  } catch {
    /* fall through to default */
  }
  return makeState('blank');
}

/** Drop robot references to targets/actions/endgames/sources that no longer exist in the game. */
function reconcile(game: GameConfig, robots: RobotStrategy[]): RobotStrategy[] {
  const tIds = new Set(game.targets.map((t) => t.id));
  const aIds = new Set(game.autoActions.map((a) => a.id));
  const sIds = new Set(game.pieceTypes.flatMap((p) => p.sources.map((s) => s.id)));
  const firstSource = game.pieceTypes[0]?.sources[0]?.id ?? '';
  return robots.map((r) => {
    const el = game.endgameElements.find((e) => e.id === r.endgame.elementId);
    return {
      ...r,
      auto: {
        ...r.auto,
        actionIds: r.auto.actionIds.filter((id) => aIds.has(id)),
        scores: r.auto.scores.filter((s) => tIds.has(s.targetId)).map((s) => (s.sourceId && !sIds.has(s.sourceId) ? { ...s, sourceId: null } : s)),
      },
      teleop: {
        ...r.teleop,
        priorities: r.teleop.priorities.filter((p) => tIds.has(p.targetId)),
        patterns: r.teleop.patterns.map((p) => ({
          ...p,
          sourceId: sIds.has(p.sourceId) ? p.sourceId : firstSource,
          targetId: p.targetId && tIds.has(p.targetId) ? p.targetId : null,
          passToSourceId: p.passToSourceId && sIds.has(p.passToSourceId) ? p.passToSourceId : null,
          when:
            p.when && p.when.kind !== 'always' && !(p.when.kind.startsWith('target') ? tIds.has(p.when.refId ?? '') : game.boosts.some((b) => b.id === p.when!.refId))
              ? { kind: 'always' as const }
              : p.when,
        })),
      },
      endgame: {
        ...r.endgame,
        pieceSourceId: r.endgame.pieceSourceId && sIds.has(r.endgame.pieceSourceId) ? r.endgame.pieceSourceId : null,
        elementId: el ? el.id : null,
        levelId: el ? (el.levels.some((l) => l.id === r.endgame.levelId) ? r.endgame.levelId : (el.levels[0]?.id ?? null)) : null,
      },
    };
  });
}

/** Fix game-internal references after an edit (deleted targets / piece types). */
function cleanGame(game: GameConfig): GameConfig {
  const tIds = new Set(game.targets.map((t) => t.id));
  const pIds = new Set(game.pieceTypes.map((p) => p.id));
  const fallback = game.pieceTypes[0]?.id ?? '';
  return {
    ...game,
    targets: game.targets.map((t) => {
      const ids = t.pieceTypeIds.filter((id) => pIds.has(id));
      return { ...t, pieceTypeIds: ids.length ? ids : [fallback] };
    }),
    endgameElements: game.endgameElements.map((e) =>
      e.pieceTypeId == null || pIds.has(e.pieceTypeId) ? e : { ...e, pieceTypeId: e.acceptsPiece ? fallback : null },
    ),
    boosts: game.boosts.filter((b) => tIds.has(b.chargeTargetId) && tIds.has(b.boostedTargetId)),
    setBonuses: game.setBonuses
      .map((b) => ({ ...b, parts: b.parts.filter((p) => tIds.has(p.targetId)) }))
      .filter((b) => b.parts.length > 0),
    rankingPoints: game.rankingPoints.map((rp) => ({
      ...rp,
      conditions: rp.conditions.map((c) => ({
        ...c,
        targetIds: c.targetIds.filter((id) => tIds.has(id)),
        bonusIds: (c.bonusIds ?? []).filter((id) => game.setBonuses.some((b) => b.id === id)),
      })),
    })),
  };
}

export default function App() {
  const [state, setState] = useState<AppState>(load);
  type Tab = 'game' | 'robots' | 'match';
  const [tab, setTabState] = useState<Tab>(() => (location.hash === '#game' ? 'game' : location.hash === '#match' ? 'match' : 'robots'));
  const setTab = (t: Tab) => {
    setTabState(t);
    history.replaceState(null, '', `#${t}`);
  };
  const [playT, setPlayT] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { game, robots } = state;

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const results = useMemo(() => new Map(robots.map((r) => [r.id, simulate(game, r)])), [game, robots]);

  const setGame = (g: GameConfig) =>
    setState((s) => {
      const game = cleanGame(g);
      return { game, robots: reconcile(game, s.robots) };
    });
  const onTargetAdded = (t: ScoringTarget) =>
    setState((s) => ({
      ...s,
      robots: s.robots.map((r) => ({ ...r, teleop: { ...r.teleop, priorities: [...r.teleop.priorities, { id: uid('pr'), targetId: t.id, maxCount: null }] } })),
    }));
  const setRobot = (i: number, r: RobotStrategy) => setState((s) => ({ ...s, robots: s.robots.map((x, j) => (j === i ? r : x)) }));
  const freeSlot = () => {
    const used = new Set(robots.map((r) => r.colorSlot));
    for (let i = 0; i < MAX_ROBOTS; i++) if (!used.has(i)) return i;
    return 0;
  };
  const addRobot = () => setState((s) => ({ ...s, robots: [...s.robots, newRobot(s.game, freeSlot())] }));
  const duplicate = (i: number) =>
    setState((s) => {
      const src = s.robots[i];
      const copy: RobotStrategy = structuredClone(src);
      copy.id = uid('bot');
      copy.colorSlot = freeSlot();
      copy.name = `${src.name} (copy)`;
      const list = s.robots.slice();
      list.splice(i + 1, 0, copy);
      return { ...s, robots: list };
    });

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${game.name.replace(/[^\w-]+/g, '_') || 'strategy'}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importJson = async (file: File) => {
    try {
      const raw = JSON.parse(await file.text()) as AppState;
      if (!raw?.game?.targets || !Array.isArray(raw.robots)) throw new Error('Not a strategy file');
      const s = migrate(raw);
      setState({ game: s.game, robots: reconcile(s.game, s.robots) });
    } catch (e) {
      alert(`Couldn't import: ${(e as Error).message}`);
    }
  };

  return (
    <div className="viz-root app">
      <header className="app-head">
        <div>
          <h1>FRC Strategy Calculator</h1>
          <div className="muted small">{game.name}</div>
        </div>
        <nav className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'game'} className={tab === 'game' ? 'active' : ''} onClick={() => setTab('game')}>
            1 · Game setup
          </button>
          <button role="tab" aria-selected={tab === 'robots'} className={tab === 'robots' ? 'active' : ''} onClick={() => setTab('robots')}>
            2 · Robots &amp; comparison
          </button>
          <button role="tab" aria-selected={tab === 'match'} className={tab === 'match' ? 'active' : ''} onClick={() => setTab('match')}>
            3 · Match
          </button>
        </nav>
        <div className="row gap">
          <button type="button" onClick={exportJson}>
            Export
          </button>
          <button type="button" onClick={() => fileRef.current?.click()}>
            Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importJson(f);
              e.target.value = '';
            }}
          />
        </div>
      </header>

      {tab === 'match' ? (
        <main className="page">
          <MatchView game={game} robots={robots} match={state.match ?? defaultMatch(robots)} onChange={(m) => setState((s) => ({ ...s, match: m }))} />
        </main>
      ) : tab === 'game' ? (
        <main className="page">
          <GameEditor
            game={game}
            onChange={setGame}
            onTargetAdded={onTargetAdded}
            onLoadPreset={(key) => {
              setPlayT(null);
              setState(makeState(key));
            }}
          />
        </main>
      ) : (
        <main className="page compare">
          <div className="robots-col">
            {robots.map((r, i) => (
              <RobotEditor
                key={r.id}
                robot={r}
                game={game}
                result={results.get(r.id)!}
                onChange={(nr) => setRobot(i, nr)}
                onDuplicate={() => duplicate(i)}
                onRemove={() =>
                  setState((s) => {
                    const gone = s.robots[i].id;
                    const clear = (l: (string | null)[]) => l.map((id) => (id === gone ? null : id));
                    return { ...s, robots: s.robots.filter((_, j) => j !== i), match: s.match && { red: clear(s.match.red), blue: clear(s.match.blue) } };
                  })
                }
              />
            ))}
            <button type="button" className="add-robot" onClick={addRobot} disabled={robots.length >= MAX_ROBOTS}>
              {robots.length >= MAX_ROBOTS ? `Max ${MAX_ROBOTS} robots` : '+ Add robot'}
            </button>
          </div>
          <div className="results-col">
            <section className="panel">
              <Playback game={game} robots={robots} results={results} t={playT} setT={setPlayT} />
              <ScoreChart game={game} robots={robots} results={results} cursorT={playT} />
            </section>
            <section className="panel">
              <h2>Results</h2>
              <ResultsTable game={game} robots={robots} results={results} />
            </section>
            {robots.some((r) => r.visible && results.get(r.id)!.legs.length > 0) && (
              <section className="panel">
                <h2>Field routes</h2>
                <p className="muted small">Drive legs each visible robot takes in its simulated match (thicker = driven more often). Edit spots in Game setup → Field map.</p>
                <FieldMap
                  game={game}
                  routes={robots
                    .filter((r) => r.visible && results.get(r.id)!.legs.length > 0)
                    .map((r) => ({ name: r.name, colorSlot: r.colorSlot, legs: results.get(r.id)!.legs }))}
                />
              </section>
            )}
          </div>
        </main>
      )}
    </div>
  );
}
