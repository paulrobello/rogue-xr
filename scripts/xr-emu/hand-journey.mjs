export async function handJourney({ ev, enterVr, press, waitFor, record, shot, aim, pullTrigger }) {
  await ev(() => {
    window.__xrEmu.device.primaryInputMode = 'hand';
  });
  await enterVr();
  const sources = await ev(() =>
    Array.from(window.__xrEmu.session.session.inputSources, (s) => [s.handedness, !!s.hand]),
  );
  record('tracked-hands', sources.length === 2 && sources.every(([, hand]) => hand), sources);
  const hovered = await press('title-settings', 'left');
  record(
    'left-pinch-settings',
    hovered === 'title-settings' && (await ev(() => window.__flow.flow.phase === 'settings')),
    hovered,
  );
  await shot('hand-settings');
  await press('settings-back');
  await press('title-enter-seed');
  for (const ch of 'BRASS042') await press(`seedpad-k-${ch}`);
  await press('seedpad-done');
  record('pinch-keypad', await ev(() => window.__flow.ui.seed === 'BRASS042'));
  await press('title-new-run');
  if (
    !(await waitFor(
      'exploring',
      () =>
        window.__flow.flow.phase === 'explore' && document.getElementById('loading-screen').hidden,
    ))
  )
    return;
  const glyphVisible = await ev(async () => {
    const p = window.__xrEmu;
    const { rig, world } = p.ctx();
    const glyph = world.getObjectByName('hand-menu-glyph');
    const right = p.device.hands.right;
    const left = p.device.hands.left;
    const y = p.device.position.y;
    left.setPin({
      anchor: 'wrist',
      target: [-0.16, y - 0.23, -0.36],
      wristRotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
    });
    for (let i = 0; i < 120 && !glyph.visible; i++) await p.frames(1);
    if (!glyph.visible) throw Error('Wrist glyph is hidden');
    for (const depth of [0.05, 0.002, 0.06]) {
      const v = rig.worldToLocal(glyph.localToWorld(glyph.position.clone().set(0, 0, depth)));
      right.setPin({ anchor: 'index-tip', target: [v.x + 0.008, v.y, v.z] });
      await p.frames(5);
    }
    right.setPin(null);
    left.setPin(null);
    return true;
  });
  record(
    'hand-menu',
    glyphVisible && (await waitFor('radial', () => window.__flow.ui.radialInteractive)),
    glyphVisible,
  );
  if (await ev(() => window.__flow.ui.menuOpen)) {
    await press('menu-cancel');
    record('pinch-resume', await ev(() => !window.__flow.ui.menuOpen));
  }
  await ev(() => window.__combat.teleportToEncounter());
  if (
    !(await waitFor(
      'hand-fight',
      () => window.__combat.session?.controller.state.piles.hand.length > 0,
      undefined,
      30000,
    ))
  )
    return;
  await ev(() => window.__xrEmu.frames(30));
  await aim('right', await ev(() => window.__xrEmu.worldOf('player-rig', [0, 0, -5])));
  await ev(() => window.__xrEmu.frames(8));
  record(
    'palm-fan',
    await ev(() => window.__combat.session.fan.root.parent?.name === 'tracked-palm-grip'),
  );
  const card = await ev(() => {
    const s = window.__combat.session;
    const c =
      s.controller.state.piles.hand.find((c) => c.def.id === 'strike') ??
      s.controller.state.piles.hand[0];
    const at = s.worldOf('card', c.uid);
    return { at, uid: c.uid, id: c.def.id };
  });
  await ev((at) => window.__xrEmu.aimAt('right', at, [0.08, -0.18, -0.09]), card.at);
  await ev(() => window.__xrEmu.frames(8));
  const hoveredUid = await ev(() => {
    const s = window.__combat.session;
    return s.controller.state.piles.hand[s.fan.hovered]?.uid;
  });
  record('pinch-hover', hoveredUid === card.uid, { hoveredUid, card });
  await shot('hand-fan');
  await pullTrigger('right');
  record('pinch-grab', await ev(() => window.__combat.session.holdingCard), card);
  await pullTrigger('left');
  record('left-pinch-return', await ev(() => !window.__combat.session.holdingCard));
  await ev(() => window.__xrEmu.frames(30));
  await pullTrigger('right');
  const foe = await ev(() => {
    const s = window.__combat.session;
    return s.worldOf('enemy', s.controller.state.enemies[0].id);
  });
  await aim('right', foe);
  await ev(() => window.__xrEmu.frames(5));
  await pullTrigger('right');
  const decision = await ev(() => window.__combat.session.fling.lastDecision);
  record(
    'pinch-play',
    decision?.uid === card.uid &&
      decision.outcome === 'played' &&
      decision.via === 'aim' &&
      !!decision.targetId,
    decision,
  );
  await shot('hand-play');
}
