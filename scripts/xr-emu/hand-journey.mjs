export async function handJourney({ ev, enterVr, press, waitFor, record, shot }) {
  await ev(() => {
    window.__xrEmu.device.primaryInputMode = 'hand';
  });
  await enterVr();
  // A dev-server reload can replace the emulator between choosing hands and session entry.
  await ev(async () => {
    const p = window.__xrEmu;
    if (p.device.primaryInputMode !== 'hand') p.device.primaryInputMode = 'hand';
    await p.frames(6);
  });
  const sources = await ev(() =>
    Array.from(window.__xrEmu.session.session.inputSources, (s) => [s.handedness, !!s.hand]),
  );
  record('tracked-hands', sources.length === 2 && sources.every(([, hand]) => hand), sources);
  const hovered = await press('title-settings', 'left');
  record(
    'left-tap-settings',
    hovered === 'title-settings' && (await ev(() => window.__flow.flow.phase === 'settings')),
    hovered,
  );
  await shot('hand-settings');
  await press('settings-handMovement-tilt');
  await shot('hand-settings-tilt');
  await press('settings-handMovement-miniature');
  await shot('hand-settings-map');
  await press('settings-handMovement-stick');
  await press('settings-minimap');
  await press('minimap-enabled-on');
  const dragged = await ev(async () => {
    const p = window.__xrEmu;
    const { rig, ui } = p.ctx();
    const rail = ui.root.getObjectByName('minimap-horizontal-rail');
    const hand = p.device.hands.right;
    const before = ui.deps.settings().minimapHorizontal;
    for (const [x, depth] of [
      [0, 0.05],
      [0, 0.001],
      [0.08, 0.001],
      [0.08, 0.05],
    ]) {
      const pos = rig.worldToLocal(rail.localToWorld(rail.position.clone().set(x, 0, 0)));
      hand.setPin({ anchor: 'index-tip', target: [pos.x + 0.008, pos.y, pos.z + depth] });
      await p.frames(5);
    }
    hand.setPin(null);
    return ui.deps.settings().minimapHorizontal > before;
  });
  record('finger-drag-minimap', dragged);
  await press('minimap-back');
  await press('settings-back');
  await press('title-enter-seed');
  for (const ch of 'BRASS042') await press(`seedpad-k-${ch}`);
  await press('seedpad-done');
  record('tap-keypad', await ev(() => window.__flow.ui.seed === 'BRASS042'));
  await press('title-new-run');
  if (
    !(await waitFor(
      'exploring',
      () =>
        window.__flow.flow.phase === 'explore' && document.getElementById('loading-screen').hidden,
    ))
  )
    return;
  const travel = await ev(async () => {
    const p = window.__xrEmu;
    const { rig, world } = p.ctx();
    const { left, right } = p.device.hands;
    const y = p.device.position.y;
    const pin = (hand, x, z) =>
      hand.setPin({
        anchor: 'wrist',
        target: [x, y - 0.16, z],
        wristRotation: [0, 0, hand === left ? Math.SQRT1_2 : -Math.SQRT1_2, Math.SQRT1_2],
      });
    left.poseId = right.poseId = 'open';
    pin(left, -0.12, -0.32);
    pin(right, 0.12, -0.32);
    await p.frames(8);
    const visible = ['left', 'right'].every(
      (side) => world.getObjectByName(`travel-ring-${side}`)?.visible,
    );
    const start = rig.position.clone();
    const yaw = rig.rotation.y;
    left.poseId = right.poseId = 'pinch-middle';
    await p.frames(5);
    pin(left, -0.12, -0.4);
    pin(right, 0.16, -0.32);
    await p.frames(8);
    return { visible, distance: start.distanceTo(rig.position), turn: yaw - rig.rotation.y };
  });
  record(
    'travel-rings',
    travel.visible && travel.distance > 0.01 && Math.abs(travel.turn - Math.PI / 6) < 0.01,
    travel,
  );
  await shot('travel-rings');
  const ringDrift = await ev(async () => {
    const p = window.__xrEmu;
    const { rig } = p.ctx();
    for (const hand of Object.values(p.device.hands)) {
      hand.poseId = 'default';
      hand.setPin(null);
    }
    await p.frames(4);
    const start = rig.position.clone();
    await p.frames(6);
    return start.distanceTo(rig.position);
  });
  record('ring-release', ringDrift < 0.001, ringDrift);
  for (const mode of ['tilt', 'miniature']) {
    const result = await ev(async (choice) => {
      const p = window.__xrEmu;
      const { ui, camera, rig, world } = p.ctx();
      const { left, right } = p.device.hands;
      ui.openMenu(camera);
      ui.activate('menu-settings');
      if (!ui.activate(`settings-handMovement-${choice}`)) throw Error(choice);
      await p.frames(3);
      const hidden = !world.getObjectByName('travel-ring-left').visible;
      ui.closeMenu();
      left.poseId = 'open';
      const angle = choice === 'tilt' ? -Math.PI / 12 : 0;
      left.setPin({
        anchor: 'wrist',
        target: [-0.08, p.device.position.y - 0.22, -0.31],
        wristRotation:
          choice === 'tilt'
            ? [
                Math.sin(angle / 2) * Math.SQRT1_2,
                -Math.sin(angle / 2) * Math.SQRT1_2,
                Math.cos(angle / 2) * Math.SQRT1_2,
                Math.cos(angle / 2) * Math.SQRT1_2,
              ]
            : [0, 0, 0, 1],
      });
      await p.frames(5);
      const start = rig.position.clone();
      left.poseId = 'pinch-middle';
      await p.frames(5);
      if (choice === 'miniature') {
        const room = world.getObjectByName('palm-room');
        if (!room.visible) throw Error('missing palm map');
        const yaw = rig.rotation.y;
        const roll = (angle) =>
          right.setPin({
            anchor: 'wrist',
            target: [0.12, p.device.position.y - 0.16, -0.34],
            wristRotation: [
              0,
              0,
              Math.sin((angle - Math.PI / 2) / 2),
              Math.cos((angle - Math.PI / 2) / 2),
            ],
          });
        right.poseId = 'open';
        roll(0);
        await p.frames(4);
        right.poseId = 'pinch-middle';
        await p.frames(4);
        roll(-Math.PI / 15);
        await p.frames(5);
        if (
          !room.visible ||
          Math.abs(yaw - rig.rotation.y - Math.PI / 6) > 0.01 ||
          rig.position.distanceTo(start) > 0.001
        )
          throw Error('Map turn failed or jumped');
        roll(0);
        await p.frames(4);
        roll(Math.PI / 15);
        await p.frames(5);
        if (Math.abs(yaw - rig.rotation.y - Math.PI / 6) > 0.01)
          throw Error('Second snap from one pinch');
        right.poseId = 'open';
        roll(0);
        await p.frames(4);
        right.poseId = 'pinch-middle';
        await p.frames(4);
        roll(Math.PI / 15);
        await p.frames(5);
        if (!room.visible || Math.abs(yaw - rig.rotation.y) > 0.01)
          throw Error('Map reverse turn failed');
        right.poseId = 'open';
        await p.frames(4);
        const target = rig.worldToLocal(room.position.clone());
        for (const height of [0.06, 0.003]) {
          right.setPin({
            anchor: 'index-tip',
            target: [target.x + 0.008, target.y + height, target.z + 0.018],
          });
          await p.frames(5);
        }
      }
      return { hidden, distance: rig.position.distanceTo(start) };
    }, mode);
    record(`ring-${mode}`, result.hidden && result.distance > 0.01, result);
    if (mode === 'tilt') {
      const turn = await ev(async () => {
        const p = window.__xrEmu;
        const { rig } = p.ctx();
        const { left, right } = p.device.hands;
        left.poseId = right.poseId = 'open';
        const roll = (angle) =>
          right.setPin({
            anchor: 'wrist',
            target: [0.15, p.device.position.y - 0.18, -0.33],
            wristRotation: [
              0,
              0,
              Math.sin((angle - Math.PI / 2) / 2),
              Math.cos((angle - Math.PI / 2) / 2),
            ],
          });
        roll(0);
        await p.frames(5);
        const start = rig.position.clone();
        const yaw = rig.rotation.y;
        right.poseId = 'pinch-middle';
        await p.frames(5);
        roll(-Math.PI / 15);
        await p.frames(5);
        const clockwise = yaw - rig.rotation.y;
        roll(0);
        await p.frames(5);
        roll(Math.PI / 15);
        await p.frames(5);
        const held = yaw - rig.rotation.y;
        right.poseId = 'open';
        roll(0);
        await p.frames(4);
        right.poseId = 'pinch-middle';
        await p.frames(4);
        roll(Math.PI / 15);
        await p.frames(5);
        return {
          clockwise,
          held,
          net: yaw - rig.rotation.y,
          drift: start.distanceTo(rig.position),
        };
      });
      record(
        'right-tilt-turn',
        Math.abs(turn.clockwise - Math.PI / 6) < 0.01 &&
          Math.abs(turn.held - turn.clockwise) < 0.01 &&
          Math.abs(turn.net) < 0.01 &&
          turn.drift < 0.001,
        turn,
      );
    }
    if (mode === 'miniature') await shot('palm-room');
    await ev(async () => {
      const p = window.__xrEmu;
      for (const hand of Object.values(p.device.hands)) {
        hand.poseId = 'default';
        hand.setPin(null);
      }
      await p.frames(4);
    });
  }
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
    // The glyph can still be visible at the previous pose until the next XR frame.
    await p.frames(4);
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
    record('tap-resume', await ev(() => !window.__flow.ui.menuOpen));
  }
  const mapVisible = () =>
    ev(() =>
      window.__xrEmu.scenes.some((s) => s.getObjectByName('minimap-anchor')?.children[0]?.visible),
    );
  await ev(() => window.__xrEmu.frames(12));
  record('explore-minimap', await mapVisible());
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
  record('combat-hides-minimap', !(await mapVisible()));
  const fanStart = await ev(() =>
    window.__combat.session.fan.root
      .getWorldPosition(window.__combat.camera.position.clone())
      .toArray(),
  );
  await ev(() => {
    const { device } = window.__xrEmu;
    device.hands.left.setPin({
      anchor: 'wrist',
      target: [-0.35, device.position.y - 0.47, -0.24],
      wristRotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
    });
  });
  await ev(() => window.__xrEmu.frames(8));
  record(
    'floating-fan',
    await ev((start) => {
      const fan = window.__combat.session.fan.root;
      const point = fan.getWorldPosition(fan.position.clone());
      return (
        fan.parent?.name === 'floating-card-fan' &&
        point.distanceTo(fan.position.clone().fromArray(start)) < 0.001
      );
    }, fanStart),
  );
  const card = await ev(() => {
    const s = window.__combat.session;
    const c =
      s.controller.state.piles.hand.find((c) => c.def.id === 'strike') ??
      s.controller.state.piles.hand[0];
    const at = s.worldOf('card', c.uid);
    return { at, uid: c.uid, id: c.def.id };
  });
  const trackingPoint = (point, side = 'right') =>
    ev(
      ({ at, side }) => {
        const { rig } = window.__xrEmu.ctx();
        const target = rig.worldToLocal(rig.position.clone().copy(at));
        target.x += side === 'right' ? 0.008 : -0.008;
        return target.toArray();
      },
      { at: point, side },
    );
  const cardPoint = await trackingPoint(card.at);
  const pinIndexTip = (target, side = 'right') =>
    ev(
      async ({ target, side }) => {
        const p = window.__xrEmu;
        p.device.hands[side].setPin({ anchor: 'index-tip', target });
        await p.frames(8);
      },
      { target, side },
    );
  const pinch = (value, side = 'right') =>
    ev(
      async ({ value, side }) => {
        const p = window.__xrEmu;
        p.device.hands[side].updatePinchValue(value);
        await p.frames(6);
      },
      { value, side },
    );
  const heldPoint = [0.08, cardPoint[1] - 0.025, -0.36];
  await pinIndexTip(cardPoint);
  await ev(() => window.__xrEmu.frames(8));
  const hoveredUid = await ev(() => {
    const s = window.__combat.session;
    return s.controller.state.piles.hand[s.fan.hovered]?.uid;
  });
  record('pinch-hover', hoveredUid === card.uid, { hoveredUid, card });
  await shot('hand-fan');
  for (const degrees of [20, -20, 0]) {
    await ev(async (yaw) => {
      const p = window.__xrEmu;
      p.setHead(p.device.position.y, 0, (yaw * Math.PI) / 180);
      await p.frames(5);
    }, degrees);
    if (degrees) await shot(degrees > 0 ? 'hand-look-left' : 'hand-look-right');
  }
  // Closing the fingers can carry the index onto the neighbouring face before selectstart.
  const drift = await ev(async () => {
    const p = window.__xrEmu;
    const { rig } = p.ctx();
    const session = window.__combat.session;
    const hand = session.controller.state.piles.hand;
    const adjacent = hand[session.fan.hovered + 1] ?? hand[session.fan.hovered - 1];
    const point = session.worldOf('card', adjacent.uid);
    const target = rig.worldToLocal(point.clone());
    const right = p.device.hands.right;
    right.updatePinchValue(0.65);
    right.setPin({ anchor: 'index-tip', target: [target.x + 0.008, target.y, target.z] });
    await p.frames(3);
    const highlighted = hand[session.fan.hovered]?.uid;
    const actual = hand[session.fan.touchedCard(session.xr.indexTip)]?.uid;
    right.updatePinchValue(1);
    await p.frames(6);
    return { adjacent: adjacent.uid, actual, highlighted, grabbed: session.fling.holding?.uid };
  });
  record(
    'pinch-grab',
    drift.actual === drift.adjacent && drift.highlighted === card.uid && drift.grabbed === card.uid,
    drift,
  );
  await pinIndexTip(heldPoint);
  await ev(() => window.__xrEmu.frames(18));
  await pinch(0);
  record(
    'pinch-stationary-return',
    await ev(() => {
      const s = window.__combat.session;
      return !s.holdingCard && s.fling.lastDecision?.outcome === 'sprung-back';
    }),
    await ev(() => window.__combat.session.fling.lastDecision),
  );
  await ev(() => window.__xrEmu.frames(36));
  await pinIndexTip(cardPoint);
  await ev(() => window.__xrEmu.frames(8));
  await pinch(1);
  record('pinch-grab-again', await ev(() => window.__combat.session.holdingCard));
  await pinIndexTip(heldPoint);
  await ev(() => window.__xrEmu.frames(8));
  await shot('hand-held');
  const cornerError = await ev(() => {
    const s = window.__combat.session;
    const body = s.fan.root.getObjectByName('card-fan-bodies');
    if (!s.fling.holding) return null;
    const matrix = body.matrix.clone();
    body.getMatrixAt(s.fling.holding.index, matrix);
    const corner = body.position
      .clone()
      .set(0.5, -0.5, 0)
      .applyMatrix4(matrix)
      .applyMatrix4(body.matrixWorld);
    const anchor = window.__xrEmu
      .ctx()
      .rig.children.find((o) => o.name === 'tracked-pinch' && o.visible && o.position.x > 0);
    return anchor ? corner.distanceTo(anchor.getWorldPosition(body.position.clone())) : null;
  });
  record('pinch-corner', cornerError !== null && cornerError < 0.001, cornerError);
  const throwDown = (side = 'right', from = heldPoint) =>
    ev(
      async ({ side, from: [x, y, z] }) => {
        const p = window.__xrEmu;
        const hand = p.device.hands[side];
        // Match the session clock used to sample palm motion, including after screenshots.
        const frameTime = () =>
          new Promise((resolve) => p.session.session.requestAnimationFrame(resolve));
        const start = await frameTime();
        for (let step = 0; step < 40; step++) {
          const elapsed = ((await frameTime()) - start) / 1000;
          hand.setPin({ anchor: 'index-tip', target: [x, y - elapsed, z] });
          if (elapsed >= 0.24 && step >= 4) break;
        }
        await p.frames(1);
        const visible = p.ctx().world.getObjectByName('hand-throw-target')?.visible;
        hand.updatePinchValue(0);
        await p.frames(6);
        return visible;
      },
      { side, from },
    );
  const throwTargetVisible = await throwDown();
  const decision = await ev(() => window.__combat.session.fling.lastDecision);
  record(
    'pinch-throw-play',
    decision?.uid === card.uid &&
      decision.outcome === 'played' &&
      !!decision.targetId &&
      throwTargetVisible &&
      decision.speed >= 0.45,
    { decision, throwTargetVisible },
  );
  await shot('hand-play');
  const pressControl = async (kind) => {
    await ev(async (key) => {
      const p = window.__xrEmu;
      p.device.hands.right.setPin(null);
      p.aimAt('right', window.__combat.session.worldOf(key), [0.14, -0.19, -0.18]);
      await p.frames(6);
    }, kind);
    await pinch(1);
    await pinch(0);
  };
  await ev(() => window.__xrEmu.frames(45));
  const tapControl = async (kind) => {
    const point = await ev((key) => {
      const { world, camera } = window.__xrEmu.ctx();
      const button = world.getObjectByName(key);
      const centre = button.getWorldPosition(button.position.clone());
      const front = button.getWorldDirection(button.position.clone());
      return {
        distance: centre.distanceTo(camera.getWorldPosition(centre.clone())),
        centre,
        near: centre.clone().addScaledVector(front, 0.055),
      };
    }, kind);
    const expected = Math.hypot(0.38, 0.125, 0.495, kind === 'flee' ? 0.13 * 0.53 : 0);
    record(`seated-distance-${kind}`, Math.abs(point.distance - expected) < 0.001, point.distance);
    const near = await trackingPoint(point.near);
    await pinIndexTip(near);
    await pinIndexTip(await trackingPoint(point.centre));
    await pinIndexTip(near);
  };
  const playLeft = async (id) => {
    const pos = await ev((name) => {
      const s = window.__combat.session;
      const c = s.controller.state.piles.hand.find((c) => c.def.id === name);
      return c && s.worldOf('card', c.uid);
    }, id);
    if (!pos) throw Error(`Missing ${id}`);
    const leftPoint = [-0.12, heldPoint[1], heldPoint[2]];
    await pinIndexTip(await trackingPoint(pos, 'left'), 'left');
    await pinch(1, 'left');
    await pinIndexTip(leftPoint, 'left');
    await pinch(1);
    await pinch(0);
    record(
      `left-hold-${id}`,
      await ev((name) => {
        const s = window.__combat.session;
        return s.fling.holding?.card.id === name && (name !== 'cog-toss' || !s.cardTipShown);
      }, id),
    );
    await shot(`hand-left-${id}`);
    const marker = await throwDown('left', leftPoint);
    const result = await ev(() => window.__combat.session.fling.lastDecision);
    record(
      `left-throw-${id}`,
      result?.cardId === id &&
        result.outcome === 'played' &&
        (id !== 'cog-toss' || (marker && !!result.targetId)),
      result,
    );
  };
  await playLeft('cog-toss');
  if (!(await waitFor('waiting-die', () => window.__combat.session.awaitingThrow))) return;
  await pinIndexTip(heldPoint);
  await pinch(1);
  const die = await ev(() => {
    const s = window.__combat.session;
    const mesh = s.dice.waiting;
    const anchor = window.__xrEmu
      .ctx()
      .rig.children.find((o) => o.name === 'tracked-pinch' && o.visible && o.position.x > 0);
    if (!mesh || !anchor) return null;
    const local = anchor.worldToLocal(mesh.getWorldPosition(mesh.position.clone()));
    return { local: local.toArray(), radius: s.dice.waitingRadius, pulse: s.dice.pulse };
  });
  record(
    'pinched-die',
    !!die &&
      Math.hypot(die.local[0], die.local[1] - 0.65 * die.radius, die.local[2]) < 0.001 &&
      die.pulse === 0,
    die,
  );
  await shot('hand-die');
  await ev(async () => {
    const p = window.__xrEmu;
    p.device.hands.right.setPinchValueImmediate(0);
    await p.frames(6);
  });
  await pinIndexTip([-0.14, heldPoint[1], heldPoint[2]], 'left');
  await pinch(1, 'left');
  await pinch(1);
  await pinch(0);
  const heldLeft = await ev(() => {
    const s = window.__combat.session;
    const anchor = window.__xrEmu
      .ctx()
      .rig.children.find((o) => o.name === 'tracked-pinch' && o.visible && o.position.x < 0);
    if (!anchor || !s.dice.waiting || !s.awaitingThrow) return false;
    const expected = anchor.localToWorld(
      anchor.position.clone().set(0, s.dice.waitingRadius * 0.65, 0),
    );
    return expected.distanceTo(s.dice.waiting.getWorldPosition(expected.clone())) < 0.001;
  });
  record('left-holds-die-through-right-release', heldLeft);
  await shot('hand-left-die');
  await pinch(0, 'left');
  if (!(await waitFor('die-settled', () => window.__combat.session.stage === 'idle'))) return;
  record('left-throws-die', heldLeft && (await ev(() => !window.__combat.session.awaitingThrow)));
  await ev(() => window.__xrEmu.frames(35));
  await playLeft('defend');
  await ev(() => window.__xrEmu.frames(35));
  const steam = await ev(() => ({
    remaining: window.__combat.session.controller.state.player.steam,
    glow: window.__xrEmu.ctx().world.getObjectByName('end-turn').material.emissiveIntensity,
  }));
  record('empty-steam-highlight', steam.remaining === 0 && steam.glow > 0, steam);
  await shot('hand-zero');
  await tapControl('end-turn');
  if (
    !(await waitFor('next-hand', () => {
      const s = window.__combat.session;
      return !s.enemyPhase && s.controller.state.piles.hand.some((c) => c.def.type === 'sigil');
    }))
  )
    return;
  await ev(() => window.__xrEmu.frames(20));
  const glyphCard = await ev(() => {
    const s = window.__combat.session;
    const c = s.controller.state.piles.hand.find((c) => c.def.type === 'sigil');
    return s.worldOf('card', c.uid);
  });
  await pinIndexTip(await trackingPoint(glyphCard));
  await pinch(1);
  await pinIndexTip(heldPoint);
  await throwDown();
  if (!(await waitFor('finger-plate', () => window.__combat.session.plate.phase === 'ready')))
    return;
  await ev(() => window.__xrEmu.frames(18));
  const trace = await ev(async () => {
    const { SIGIL_TEMPLATES } = await import('/src/sigil/templates.ts');
    const p = window.__xrEmu;
    const { rig, camera } = p.ctx();
    const s = window.__combat.session;
    const pose = s.platePoseNow;
    const center = rig.position.clone().copy(pose.center);
    const depth = center.distanceTo(camera.getWorldPosition(rig.position.clone()));
    for (const stroke of SIGIL_TEMPLATES[s.plate.sigilId].strokes) {
      for (const pt of stroke) {
        const world = center
          .clone()
          .addScaledVector(pose.right, (pt.x - 0.5) * pose.halfWidth * 1.6)
          .addScaledVector(pose.up, (pt.y - 0.5) * pose.halfHeight * 1.6);
        const tip = rig.worldToLocal(world);
        p.device.hands.right.setPin({ anchor: 'index-tip', target: [tip.x + 0.008, tip.y, tip.z] });
        await p.frames(1);
      }
      p.device.hands.right.setPin({
        anchor: 'index-tip',
        target: [0.25, p.device.position.y - 0.2, -0.18],
      });
      await p.frames(4);
    }
    return {
      depth,
      points: s.plate.pointCount,
      strokes: s.plate.strokes.length,
      phase: s.plate.phase,
    };
  });
  record('finger-trace', trace.depth < 0.5 && trace.points >= 8 && trace.phase === 'ready', trace);
  await shot('hand-glyph');
  await pressControl('sigil-cast');
  const cast = await ev(() => window.__combat.session.plate.labelText);
  record('finger-cast', !!cast && !/fizzle|too short/i.test(cast), cast);
  if (
    !(await waitFor('cast-finished', () => {
      const s = window.__combat.session;
      return s?.plate.phase === 'hidden' && !s.flight && !s.launch;
    }))
  )
    return;
  await tapControl('flee');
  record('flee-confirm', await ev(() => window.__combat.session?.fleeConfirming));
  await shot('hand-flee');
  await tapControl('flee');
  if (
    await waitFor(
      'fled',
      () =>
        window.__flow.flow.phase === 'explore' && window.__combat.floor.encounter.phase === 'idle',
    )
  )
    record('restored-minimap', await mapVisible());
}
