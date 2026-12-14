import { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { BETS } from './engine/config';
import { audio } from './game/audio';
import { DEBUG, OPENING_GRID, controller } from './game/controller';
import { SlotScene } from './scene/SlotScene';
import { actions, selectGame, store, type AppDispatch } from './state/store';
import { ControlBar, DebugPanel, InfoDialog, Notice, StatusPill, TopBar } from './ui/components';
import { DEBUG_TOOLS, SPECTOR, listenForDebugKey } from './debug/flags';
import { READY_MARK } from './debug/loading';
import { DevDebugButton } from './debug/DevDebugButton';

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SlotScene | null>(null);
  const g = useSelector(selectGame);
  const dispatch = useDispatch<AppDispatch>();
  const [infoOpen, setInfoOpen] = useState(false);

  // Mount the Pixi scene once, then connect to the server.
  useEffect(() => {
    if (!host.current) return;
    const scene = new SlotScene(host.current, {
      onSlowDevice: () => {
        store.dispatch(actions.setQuality('low'));
        store.dispatch(actions.notify('Switched to Lite graphics for a smoother game'));
      },
    });
    sceneRef.current = scene;
    let cancelled = false;
    // A function, not the flag itself: TypeScript narrows a flag across awaits and calls the later checks dead.
    const gone = () => cancelled;
    let detachDebug: (() => void) | undefined;
    // With the tools off, the debug key (`) reloads with ?debug; with them on, it shows and hides them.
    const stopDebugKey = listenForDebugKey();
    // Spector has to wrap getContext before PixiJS asks for one.
    const spectorReady = SPECTOR ? import('./debug/spector').then((m) => m.startSpector()) : Promise.resolve();
    void spectorReady.then(async () => {
      await scene.init(store.getState().game.quality, OPENING_GRID);
      if (gone()) return;
      if (import.meta.env.DEV || DEBUG) {
        (window as unknown as { __boost: unknown }).__boost = { scene, store, controller };
      }
      controller.attach(scene);
      controller.start();
      performance.mark(READY_MARK);
      // the HTML splash in index.html has done its job
      const splash = document.getElementById('splash');
      splash?.classList.add('done');
      setTimeout(() => splash?.remove(), 500);
      if (DEBUG_TOOLS) {
        const { attachDebug } = await import('./debug');
        if (gone()) return;
        const debug = attachDebug(scene.app, {
          title: 'Go!Boost Reels',
          extra: (folder) => {
            const game = { quality: store.getState().game.quality };
            folder
              .add(game, 'quality', ['high', 'low'])
              .name('Quality')
              .onChange((q: 'high' | 'low') => store.dispatch(actions.setQuality(q)));
            for (const [kind, label] of [
              ['feature', 'Force: free spins'],
              ['bigWin', 'Force: big win'],
              ['wilds', 'Force: wild drop'],
              ['cascades', 'Force: 4+ cascades'],
            ] as const) {
              folder.add({ spin: () => controller.spin(kind) }, 'spin').name(label);
            }
            // eslint-disable-next-line no-console -- a debug-panel button
            folder.add({ log: () => console.log(store.getState().game) }, 'log').name('Log game state');
          },
        });
        detachDebug = () => debug.destroy();
      }
    });
    return () => {
      cancelled = true;
      stopDebugKey();
      detachDebug?.();
      controller.stop();
      scene.destroy();
      sceneRef.current = null;
    };
  }, []);

  // Space or Enter spins, unless a button or the dialog has the focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      if (e.target instanceof HTMLButtonElement || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      controller.spin();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    audio.enabled = g.sound;
  }, [g.sound]);
  useEffect(() => {
    sceneRef.current?.applyQuality(g.quality);
  }, [g.quality]);

  const dismiss = useCallback(() => dispatch(actions.dismissNotice()), [dispatch]);
  const readFps = useCallback(() => sceneRef.current?.fps ?? 0, []);
  const betIndex = BETS.indexOf(g.bet);

  return (
    <div className="app">
      <div ref={host} className="stage" />
      {import.meta.env.DEV && <DevDebugButton />}
      <TopBar
        connection={g.connection}
        transport={g.transport}
        sound={g.sound}
        quality={g.quality}
        onToggleSound={() => {
          audio.unlock();
          dispatch(actions.toggleSound());
        }}
        onToggleQuality={() => dispatch(actions.setQuality(g.quality === 'high' ? 'low' : 'high'))}
        onInfo={() => setInfoOpen(true)}
      />
      <StatusPill phase={g.phase} feature={g.feature} boost={g.boost} modifier={g.modifier} />
      <ControlBar
        balance={g.balance}
        bet={g.bet}
        win={g.win}
        phase={g.phase}
        feature={g.feature}
        canLower={betIndex > 0}
        canRaise={betIndex < BETS.length - 1}
        broke={g.phase !== 'connecting' && g.balance < BETS[0]}
        onBet={(d) => controller.stepBet(d)}
        onSpin={() => controller.spin()}
        onReset={() => controller.resetCredits()}
      />
      {DEBUG && <DebugPanel disabled={g.phase !== 'idle' || g.feature !== null} fps={readFps} onForce={(kind) => controller.spin(kind)} />}
      <Notice text={g.notice} onDismiss={dismiss} />
      <InfoDialog open={infoOpen} onClose={() => setInfoOpen(false)} rules={g.rules} />
    </div>
  );
}
