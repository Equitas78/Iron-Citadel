import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LEVEL_1,
  DEFAULT_LEVEL_2,
  DEFAULT_LEVEL_3,
  DEFAULT_LEVEL_4,
  DEFAULT_LEVEL_5,
  DEFAULT_LEVEL_6,
  MAX_LEVEL_SIZE,
  MIN_LEVEL_SIZE,
  WEAPON_SPECS,
  createBlankLevel,
  createTwoFloorLevel,
  getDefaultLevels,
  resizeLevel,
  tileKey,
  validateLevel,
} from './levels';
import { castRay, isTileSolidForMovement } from './raycast';
import {
  createEmptyInput,
  createGameState,
  damageEnemy,
  damagePlayer,
  extractHudSnapshot,
  fireActiveWeapon,
  getEnemyHitboxes,
  intersectRayWithEnemyHitboxes,
  startReload,
  stepGame,
  switchWeapon,
  triggerInteraction,
} from './simulation';
import { selectEnemyDirection, selectEnemyPose, selectWeaponFrame } from './sprites';
import { TileType } from './types';

test('all 6 default campaign levels are valid, rectangular, reachable to exit, and safe at spawn', () => {
  const defaults = getDefaultLevels();
  assert.equal(defaults.length, 6);
  assert.deepEqual(
    defaults.map((l) => l.id),
    ['level-1', 'level-2', 'level-3', 'level-4', 'level-5', 'level-6']
  );

  for (const [idx, lv] of defaults.entries()) {
    const v = validateLevel(lv);
    assert.equal(v.valid, true, `${lv.name} should be valid`);
    assert.ok(v.doorCount >= 4, `${lv.name} should have doors`);
    assert.ok(v.exitCount >= 1, `${lv.name} should have an exit switch`);
    assert.ok(v.guardCount >= 2, `${lv.name} should have Patrol Guards`);
    assert.ok(v.enforcerCount >= 1, `${lv.name} should have Heavy Enforcers`);

    // Ensure every row matches declared level width
    assert.equal(lv.grid.length, lv.height, `${lv.name} height mismatch`);
    for (let y = 0; y < lv.height; y++) {
      assert.equal(lv.grid[y].length, lv.width, `${lv.name} row ${y} width mismatch`);
    }

    // BFS reachability from playerSpawn through Empty & Door tiles to a floor tile adjacent to ExitSwitch
    const sx = Math.floor(lv.playerSpawn.x);
    const sy = Math.floor(lv.playerSpawn.y);
    const visited = new Set<string>([`${sx},${sy}`]);
    const queue: Array<[number, number]> = [[sx, sy]];
    let reachedExitAdjacent = false;
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    while (queue.length > 0) {
      const [cx, cy] = queue.shift()!;
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= lv.width || ny >= lv.height) continue;
        const t = lv.grid[ny][nx];
        if (t === TileType.ExitSwitch) {
          reachedExitAdjacent = true;
          break;
        }
        if ((t === TileType.Empty || t === TileType.Door) && !visited.has(`${nx},${ny}`)) {
          visited.add(`${nx},${ny}`);
          queue.push([nx, ny]);
        }
      }
      if (reachedExitAdjacent) break;
    }
    assert.equal(reachedExitAdjacent, true, `${lv.name} exit must be reachable from spawn`);

    // Verify 5s idle survival at spawn
    const state = createGameState(lv, idx, { phase: 'playing' });
    const empty = createEmptyInput();
    for (let i = 0; i < 120; i++) {
      stepGame(state, empty, 1 / 24, defaults.length);
    }
    assert.equal(state.phase, 'playing', `${lv.name} should stay playing during 5s idle`);
    assert.equal(state.player.hp, 100, `${lv.name} player should stay at 100 HP while idle at spawn`);
  }
});

test('DDA raycaster hits closed door and passes through fully open door', () => {
  const state = createGameState(DEFAULT_LEVEL_1, 0, { phase: 'playing' });
  // Level 1 has player spawn at (1.5, 2.5) facing East toward Door at (5, 2)
  const hitClosed = castRay(
    state.level,
    state.doors,
    state.player.x,
    state.player.y,
    1,
    0
  );
  assert.equal(hitClosed.hit, true);
  assert.equal(hitClosed.tile, TileType.Door);
  assert.equal(hitClosed.isDoorFace, true);
  assert.equal(isTileSolidForMovement(state.level, state.doors, 5, 2), true);

  // Slide door open
  const door = state.doors.get(tileKey(5, 2));
  assert.ok(door, 'Door runtime should exist at (5,2)');
  door.openAmount = 1;
  door.state = 'open';

  assert.equal(isTileSolidForMovement(state.level, state.doors, 5, 2), false);

  const hitOpen = castRay(
    state.level,
    state.doors,
    state.player.x,
    state.player.y,
    1,
    0
  );
  assert.equal(hitOpen.hit, true);
  assert.notEqual(hitOpen.tile, TileType.Door);
  assert.ok(hitOpen.perpWallDist > hitClosed.perpWallDist);
});

test('player starts with MG-42 Machine Gun, fires, reloads across 4 stages, and switches to Luger P08', () => {
  const state = createGameState(DEFAULT_LEVEL_1, 0, { phase: 'playing' });
  assert.equal(state.player.activeWeapon, 'mg');
  assert.equal(state.player.weapons.mg.mag, WEAPON_SPECS.mg.magSize);
  assert.equal(state.player.weapons.mg.reserve, 108);

  // Fire MG-42 Machine Gun once
  const fired = fireActiveWeapon(state);
  assert.equal(fired, true);
  assert.equal(state.player.weapons.mg.mag, WEAPON_SPECS.mg.magSize - 1);
  assert.equal(state.player.weaponPhase, 'firing');
  assert.equal(
    selectWeaponFrame(
      state.player.weaponPhase,
      state.player.weaponTimer,
      state.player.weaponDuration
    ),
    'fire1'
  );

  // Advance until fire animation finishes
  for (let i = 0; i < 8; i++) {
    stepGame(state, createEmptyInput(), 0.03, 2);
  }
  assert.equal(state.player.weaponPhase, 'idle');

  // Start reload and verify reload frames advance across reload1..reload4
  const reloading = startReload(state);
  assert.equal(reloading, true);
  assert.equal(state.player.weaponPhase, 'reloading');

  const seenFrames = new Set<string>();
  for (let i = 0; i < 65; i++) {
    if (state.player.weaponPhase === 'reloading') {
      seenFrames.add(
        selectWeaponFrame(
          state.player.weaponPhase,
          state.player.weaponTimer,
          state.player.weaponDuration
        )
      );
    }
    stepGame(state, createEmptyInput(), 0.03, 2);
  }
  assert.ok(seenFrames.has('reload1'));
  assert.ok(seenFrames.has('reload2'));
  assert.ok(seenFrames.has('reload3'));
  assert.ok(seenFrames.has('reload4'));
  assert.equal(state.player.weaponPhase, 'idle');
  assert.equal(state.player.weapons.mg.mag, WEAPON_SPECS.mg.magSize);
  assert.equal(state.player.weapons.mg.reserve, 107);

  // Switch to Luger P08 sidearm and fire
  assert.equal(switchWeapon(state, 'pistol'), true);
  assert.equal(state.player.activeWeapon, 'pistol');
  assert.equal(fireActiveWeapon(state), true);
  assert.equal(state.player.weapons.pistol.mag, WEAPON_SPECS.pistol.magSize - 1);
});

test('M1897 Shotgun fires 7-pellet spread with shotgun_fire SFX, fire1/fire2 pump frames, and shell-by-shell reload cues', () => {
  const state = createGameState(DEFAULT_LEVEL_1, 0, { phase: 'playing' });
  assert.equal(switchWeapon(state, 'shotgun'), true);
  assert.equal(state.player.activeWeapon, 'shotgun');
  assert.equal(state.player.weapons.shotgun.mag, 6);
  assert.equal(state.player.weapons.shotgun.reserve, 18);

  // Place a Patrol Guard directly 2 tiles in front of player to verify close-range 7-pellet devastation
  const guard = state.enemies.find((e) => e.kind === 'guard')!;
  guard.x = state.player.x + 2.0;
  guard.y = state.player.y;
  guard.z = state.player.z;
  guard.hp = 65;

  state.soundQueue.length = 0;
  assert.equal(fireActiveWeapon(state), true);
  assert.equal(state.player.weapons.shotgun.mag, 5);
  assert.ok(
    state.soundQueue.some((e) => e.type === 'shotgun_fire'),
    'Firing shotgun must trigger shotgun_fire SFX'
  );
  // Close-range 7-pellet blast should eliminate a 65-HP Patrol Guard in one shot!
  assert.equal(guard.hp, 0, 'Close-range 7-pellet shotgun blast should eliminate Patrol Guard');

  // Step through fire1 (blast) -> fire2 (pump rack) -> idle
  const seenFire = new Set<string>();
  for (let i = 0; i < 24; i++) {
    if (state.player.weaponPhase === 'firing') {
      seenFire.add(
        selectWeaponFrame(
          state.player.weaponPhase,
          state.player.weaponTimer,
          state.player.weaponDuration
        )
      );
    }
    stepGame(state, createEmptyInput(), 0.03, 6);
  }
  assert.ok(seenFire.has('fire1'));
  assert.ok(seenFire.has('fire2'));
  assert.equal(state.player.weaponPhase, 'idle');

  // Reload shotgun and verify reload1..4 frames + shotgun_shell_in & shotgun_pump SFX
  state.soundQueue.length = 0;
  assert.equal(startReload(state), true);
  assert.equal(state.player.weaponPhase, 'reloading');
  const seenReload = new Set<string>();
  const reloadSfx = new Set<string>();
  for (let i = 0; i < 65; i++) {
    if ((state.player.weaponPhase as string) === 'reloading') {
      seenReload.add(
        selectWeaponFrame(
          state.player.weaponPhase,
          state.player.weaponTimer,
          state.player.weaponDuration
        )
      );
    }
    stepGame(state, createEmptyInput(), 0.03, 6);
    for (const ev of state.soundQueue) reloadSfx.add(ev.type);
    state.soundQueue.length = 0;
  }
  assert.ok(seenReload.has('reload1'));
  assert.ok(seenReload.has('reload2'));
  assert.ok(seenReload.has('reload3'));
  assert.ok(seenReload.has('reload4'));
  assert.ok(reloadSfx.has('shotgun_shell_in'), 'Shotgun reload should emit shotgun_shell_in SFX');
  assert.ok(reloadSfx.has('shotgun_pump'), 'Shotgun reload should finish with shotgun_pump SFX');
  assert.equal(state.player.weapons.shotgun.mag, 6);
  assert.equal(state.player.weapons.shotgun.reserve, 17);
});

test('Patrol Guard and Heavy Enforcer have distinct stats, poses, and KO collapse transitions', () => {
  const state = createGameState(DEFAULT_LEVEL_1, 0, { phase: 'playing' });
  const guard = state.enemies.find((e) => e.kind === 'guard');
  const enforcer = state.enemies.find((e) => e.kind === 'enforcer');
  assert.ok(guard, 'Guard should exist');
  assert.ok(enforcer, 'Enforcer should exist');
  assert.ok(enforcer.maxHp > guard.maxHp, 'Heavy Enforcer should have higher HP than Patrol Guard');

  // Damage guard to KO
  damageEnemy(state, guard, 30, state.player.x, state.player.y);
  assert.equal(guard.state, 'hurt');
  assert.equal(selectEnemyPose(guard.state, guard.stateTimer, guard.animTime), 'hurt');

  damageEnemy(state, guard, 40, state.player.x, state.player.y);
  assert.equal(guard.hp, 0);
  assert.equal(guard.state, 'dying');
  assert.equal(state.kills, 1);
  assert.equal(state.score, guard.scoreValue);
  assert.equal(selectEnemyPose(guard.state, guard.stateTimer, guard.animTime), 'death1');

  // Advance simulation past hitstop + dying animation -> dead corpse pose
  for (let i = 0; i < 25; i++) {
    stepGame(state, createEmptyInput(), 0.03, 2);
  }
  assert.equal(guard.state, 'dead');
  assert.equal(selectEnemyPose(guard.state, guard.stateTimer, guard.animTime), 'dead');
});

test('Floors 1-5 exits transition to level_clear and final Floor 6 exit triggers victory', () => {
  const campaign = [
    { lv: DEFAULT_LEVEL_1, idx: 0, standX: 13.4, standY: 14.5 },
    { lv: DEFAULT_LEVEL_2, idx: 1, standX: 15.4, standY: 15.5 },
    { lv: DEFAULT_LEVEL_3, idx: 2, standX: 15.4, standY: 16.5 },
    { lv: DEFAULT_LEVEL_4, idx: 3, standX: 15.4, standY: 16.5 },
    { lv: DEFAULT_LEVEL_5, idx: 4, standX: 17.4, standY: 16.5 },
    { lv: DEFAULT_LEVEL_6, idx: 5, standX: 17.4, standY: 8.5 },
  ];

  for (const step of campaign) {
    const st = createGameState(step.lv, step.idx, { phase: 'playing' });
    st.player.x = step.standX;
    st.player.y = step.standY;
    st.player.angle = 0; // facing East into ExitSwitch

    assert.equal(triggerInteraction(st, campaign.length), true, `${step.lv.name} exit interact`);
    assert.equal(st.exitActivated, true);
    for (let i = 0; i < 25; i++) {
      stepGame(st, createEmptyInput(), 0.03, campaign.length);
    }
    if (step.idx < campaign.length - 1) {
      assert.equal(st.phase, 'level_clear', `${step.lv.name} should advance to next floor`);
    } else {
      assert.equal(st.phase, 'gameover', 'Final Floor 6 should complete campaign');
      assert.equal(st.endReason, 'victory');
    }
    assert.ok(st.frozenStats !== null);
  }

  // Verify blank custom level also has a valid accessible exit
  const custom = createBlankLevel(7, 16, 16);
  const v = validateLevel(custom);
  assert.equal(v.valid, true);
  assert.equal(v.exitCount, 1);
  assert.equal(v.doorCount, 1);
});

test('Floor 6 Iron Overlord has 950 HP, 3 escalating phases, reinforcements, boss_die SFX, and loot drops', () => {
  const v6 = validateLevel(DEFAULT_LEVEL_6);
  assert.equal(v6.valid, true);
  assert.equal(v6.bossCount, 1);

  const st = createGameState(DEFAULT_LEVEL_6, 5, { phase: 'playing' });
  const boss = st.enemies.find((e) => e.kind === 'boss');
  assert.ok(boss, 'Floor 6 should spawn the Iron Overlord boss');
  assert.equal(boss.maxHp, 950);
  assert.equal(boss.scoreValue, 2500);
  assert.equal(boss.bossPhase, 1);
  assert.equal(boss.reinforcementsSpawned, false);

  const enemiesBefore = st.enemies.length;
  const pickupsBefore = st.pickups.length;

  // Drop boss below 65% HP -> Phase 2 Overdrive + 2 Heavy Enforcer reinforcements
  damageEnemy(st, boss, 350, st.player.x, st.player.y);
  assert.equal(boss.hp, 600);
  assert.equal(boss.bossPhase, 2);
  assert.equal(boss.speed, 2.15);
  assert.equal(boss.reinforcementsSpawned, true);
  assert.equal(st.enemies.length, enemiesBefore + 2, 'Phase 2 spawns 2 Heavy Enforcer reinforcements');
  assert.equal(st.enemies[st.enemies.length - 1].kind, 'enforcer');

  // Drop boss below 30% HP -> Phase 3 Critical Enrage
  damageEnemy(st, boss, 350, st.player.x, st.player.y);
  assert.equal(boss.hp, 250);
  assert.equal(boss.bossPhase, 3);
  assert.equal(boss.speed, 2.55);

  // Lethal blow -> boss_die SFX, 2500 score, and 2 loot drops
  st.soundQueue.length = 0;
  damageEnemy(st, boss, 250, st.player.x, st.player.y);
  assert.equal(boss.hp, 0);
  assert.equal(boss.state, 'dying');
  assert.equal(st.score, 2500);
  assert.ok(
    st.soundQueue.some((e) => e.type === 'boss_die'),
    'Defeating boss must trigger boss_die SFX'
  );
  assert.equal(st.pickups.length, pickupsBefore + 2, 'Boss drops treasure + ammo on death');
});

test('smarter enemy AI pursues last known player position around blocking corners via BFS', () => {
  // Build a simple arena with a central divider wall (y=2..6) and open corner corridors at y=1 and y=7..8
  const custom = createBlankLevel(99, 10, 10);
  for (let y = 1; y < 9; y++) {
    custom.grid[y][5] = y >= 2 && y <= 6 ? TileType.StoneWall : TileType.Empty;
  }
  custom.playerSpawn = { x: 2.5, y: 3.5, dir: 'E' };
  custom.enemies = [{ id: 'e-smart', kind: 'guard', x: 7.5, y: 3.5 }];

  const st = createGameState(custom, 0, { phase: 'playing' });
  const guard = st.enemies[0];
  guard.alerted = true;
  guard.state = 'chase';
  guard.lastSeenX = st.player.x;
  guard.lastSeenY = st.player.y;
  guard.memoryTimer = 8.0;

  const startY = guard.y;
  for (let i = 0; i < 60; i++) {
    stepGame(st, createEmptyInput(), 1 / 30, 1);
  }

  // Because y=2..6 at x=5 is walled off, BFS routes around y=1 or y=7 rather than getting stuck at y=3.5
  assert.ok(
    Math.abs(guard.y - startY) > 0.7,
    `Enemy should route around divider wall (startY=${startY}, now=${guard.y.toFixed(2)})`
  );
});

test('mouse look turns accurately in both pointer-lock and free-cursor modes with edge turning', async () => {
  const {
    createMouseLookTracker,
    processMouseMove,
    computeEdgeTurnPixels,
    handleMouseLeaveViewport,
    resetMouseLookTracker,
  } = await import('./mouseControl');

  const tracker = createMouseLookTracker();

  // First free-cursor sample initializes position without a jump
  const d0 = processMouseMove(tracker, {
    isPointerLocked: false,
    movementX: 0,
    clientX: 500,
    rectLeft: 0,
    rectWidth: 1000,
  });
  assert.equal(d0, 0);

  // Moving right by 80px turns right by +80px
  const d1 = processMouseMove(tracker, {
    isPointerLocked: false,
    movementX: 0,
    clientX: 580,
    rectLeft: 0,
    rectWidth: 1000,
  });
  assert.equal(d1, 80);

  // Synthetic (0, 0) browser pointer-lock warp must never cause jump or phantom edge spin
  const warpDelta = processMouseMove(tracker, {
    isPointerLocked: false,
    movementX: 0,
    clientX: 0,
    clientY: 0,
    rectLeft: 0,
    rectWidth: 1000,
  });
  assert.equal(warpDelta, 0);

  // Moving right onto exact right screen border (clientX === 1000) keeps edge turning smoothly active
  processMouseMove(tracker, {
    isPointerLocked: false,
    movementX: 0,
    clientX: 1000,
    clientY: 400,
    rectLeft: 0,
    rectWidth: 1000,
  });
  const edgePx = computeEdgeTurnPixels(tracker, false, 0.05);
  assert.ok(edgePx > 0, 'Right edge should produce positive continuous turn');
  assert.equal(computeEdgeTurnPixels(tracker, true, 0.05), 0, 'Pointer lock disables edge turn');

  // Cursor slipping past the right viewport edge continues turning instead of failing
  handleMouseLeaveViewport(tracker, {
    isPointerLocked: false,
    clientX: 1004,
    clientY: 400,
    rectLeft: 0,
    rectTop: 0,
    rectWidth: 1000,
    rectHeight: 720,
  });
  assert.ok(computeEdgeTurnPixels(tracker, false, 0.05) > 0, 'Leaving right edge preserves right turn');

  // Leaving out the top edge (toward browser chrome) stops turning cleanly
  handleMouseLeaveViewport(tracker, {
    isPointerLocked: false,
    clientX: 500,
    clientY: 0,
    rectLeft: 0,
    rectTop: 0,
    rectWidth: 1000,
    rectHeight: 720,
  });
  assert.equal(computeEdgeTurnPixels(tracker, false, 0.05), 0, 'Leaving top edge stops edge turn');

  // Pointer lock uses normal movementX directly and discards >220px OS recenter warps
  const lockedDelta = processMouseMove(tracker, {
    isPointerLocked: true,
    movementX: -42,
    clientX: 500,
    rectLeft: 0,
    rectWidth: 1000,
  });
  assert.equal(lockedDelta, -42);

  const lockedWarp = processMouseMove(tracker, {
    isPointerLocked: true,
    movementX: -740,
    clientX: 0,
    rectLeft: 0,
    rectWidth: 1000,
  });
  assert.equal(lockedWarp, 0);

  resetMouseLookTracker(tracker);
  assert.equal(computeEdgeTurnPixels(tracker, false, 0.05), 0);
});

test('player taking lethal damage triggers unique player_death SFX before defeat game-over', () => {
  const state = createGameState(DEFAULT_LEVEL_1, 0, { phase: 'playing' });
  state.soundQueue.length = 0;

  // Non-lethal hit plays player_hurt only
  const killed1 = damagePlayer(state, 35);
  assert.equal(killed1, false);
  assert.equal(state.player.hp, 65);
  assert.equal(state.phase, 'playing');
  assert.deepEqual(
    state.soundQueue.map((e) => e.type),
    ['player_hurt']
  );

  // Lethal hit dropping HP to 0 triggers player_death followed by defeat, not player_hurt
  state.soundQueue.length = 0;
  const killed2 = damagePlayer(state, 90);
  assert.equal(killed2, true);
  assert.equal(state.player.hp, 0);
  assert.equal(state.phase, 'gameover');
  assert.equal(state.endReason, 'defeat');
  assert.deepEqual(
    state.soundQueue.map((e) => e.type),
    ['player_death', 'defeat']
  );

  // Subsequent damage after death does not re-emit player_death
  state.soundQueue.length = 0;
  assert.equal(damagePlayer(state, 20), false);
  assert.equal(state.soundQueue.length, 0);
});

test('isPhoneDevice detects phones via UA, touch compact viewports, and URL overrides without false positives on desktop', async () => {
  const { isPhoneDevice } = await import('./mobileDetect');

  // Desktop browser: wide screen, fine pointer, no touch
  assert.equal(
    isPhoneDevice({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
      maxTouchPoints: 0,
      hasCoarsePointer: false,
      innerWidth: 1280,
      innerHeight: 720,
      search: '',
    }),
    false
  );

  // iPhone UA
  assert.equal(
    isPhoneDevice({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
      hasCoarsePointer: true,
      innerWidth: 390,
      innerHeight: 844,
      search: '',
    }),
    true
  );

  // Android Mobile UA in landscape
  assert.equal(
    isPhoneDevice({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: 5,
      hasCoarsePointer: true,
      innerWidth: 915,
      innerHeight: 412,
      search: '',
    }),
    true
  );

  // Generic touch + coarse pointer on compact mobile screen (even with desktop UA spoofing)
  assert.equal(
    isPhoneDevice({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
      maxTouchPoints: 5,
      hasCoarsePointer: true,
      innerWidth: 412,
      innerHeight: 915,
      search: '',
    }),
    true
  );

  // Large desktop touchscreen laptop should stay in desktop mode
  assert.equal(
    isPhoneDevice({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      maxTouchPoints: 10,
      hasCoarsePointer: false,
      innerWidth: 1440,
      innerHeight: 960,
      search: '',
    }),
    false
  );

  // Explicit URL query overrides
  assert.equal(
    isPhoneDevice({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
      maxTouchPoints: 0,
      hasCoarsePointer: false,
      innerWidth: 1280,
      innerHeight: 720,
      search: '?mobile=1',
    }),
    true
  );

  assert.equal(
    isPhoneDevice({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Mobile',
      maxTouchPoints: 5,
      hasCoarsePointer: true,
      innerWidth: 390,
      innerHeight: 844,
      search: '?mobile=0',
    }),
    false
  );
});

test('Iron Overlord reliably takes hitscan damage at long range, near sanctum pillars, and can be killed cleanly to 0 HP', () => {
  const st = createGameState(DEFAULT_LEVEL_6, 5, { phase: 'playing' });
  const boss = st.enemies.find((e) => e.kind === 'boss')!;
  assert.ok(boss);

  // Open west sanctum door (5,8) and fire from far down the corridor (dist = 12 tiles)
  const door = st.doors.get(tileKey(5, 8))!;
  door.openAmount = 1;
  door.state = 'open';

  boss.x = 13.5;
  boss.y = 8.5;
  st.player.x = 1.5;
  st.player.y = 8.5;
  st.player.angle = 0;

  // Shotgun at 12 tiles must still land pellets and drop boss HP
  switchWeapon(st, 'shotgun');
  const hpBeforeShotgun = boss.hp;
  assert.equal(fireActiveWeapon(st), true);
  assert.ok(
    boss.hp < hpBeforeShotgun,
    `Shotgun at 12 tiles should damage boss (was ${hpBeforeShotgun}, now ${boss.hp})`
  );
  assert.ok(st.player.hitMarkerTimer > 0, 'Landing a hit on boss triggers hitMarkerTimer');

  // Boss standing beside sanctum pillar (8,6) where ray hits pillar slightly closer than boss center
  st.player.weaponPhase = 'idle';
  switchWeapon(st, 'mg');
  boss.x = 8.22;
  boss.y = 7.42;
  st.player.x = 6.2;
  st.player.y = 6.6;
  st.player.angle = Math.atan2(7.05 - 6.6, 8.05 - 6.2);
  const hpBeforePillarShot = boss.hp;
  assert.equal(fireActiveWeapon(st), true);
  assert.ok(
    boss.hp < hpBeforePillarShot,
    `MG shot on boss shoulder near pillar should connect (was ${hpBeforePillarShot}, now ${boss.hp})`
  );

  // Sustained fire must drain boss HP to 0 and kill it cleanly
  boss.x = 9.5;
  boss.y = 8.5;
  st.player.x = 6.5;
  st.player.y = 8.5;
  st.player.angle = 0;
  st.player.weapons.mg.reserve = 500;
  let guardSteps = 0;
  while (boss.hp > 0 && guardSteps < 200) {
    st.player.weaponPhase = 'idle';
    if (st.player.weapons.mg.mag <= 0) {
      st.player.weapons.mg.mag = 36;
    }
    fireActiveWeapon(st);
    guardSteps++;
  }
  assert.equal(boss.hp, 0, 'Sustained weapon fire must drain Iron Overlord to 0 HP');
  assert.equal(boss.state, 'dying');
  const snap = extractHudSnapshot(st, 6);
  assert.equal(snap.bossHp, 0, 'HUD snapshot reports 0 bossHp once defeated');
});

test('Rocket Launcher starts with 6 rockets, launches flying projectiles, detonates with splash damage and SFX, and stops at 0 rockets', () => {
  const st = createGameState(DEFAULT_LEVEL_6, 5, { phase: 'playing' });
  assert.equal(st.player.weapons.rocket.mag, 6);
  assert.equal(st.player.weapons.rocket.reserve, 0);

  switchWeapon(st, 'rocket');
  assert.equal(st.player.activeWeapon, 'rocket');

  // Open door (5,8) and position player facing Iron Overlord + a nearby splash target
  const door = st.doors.get(tileKey(5, 8))!;
  door.openAmount = 1;
  door.state = 'open';

  const boss = st.enemies.find((e) => e.kind === 'boss')!;
  const splashGuard = st.enemies.find((e) => e.kind === 'guard')!;
  boss.x = 10.5;
  boss.y = 8.5;
  splashGuard.x = 10.5;
  splashGuard.y = 9.8; // 1.3 tiles away from boss -> within 2.6 splash radius!
  splashGuard.hp = 65;

  st.player.x = 6.5;
  st.player.y = 8.5;
  st.player.angle = 0;

  st.soundQueue.length = 0;
  assert.equal(fireActiveWeapon(st), true);
  assert.equal(st.player.weapons.rocket.mag, 5);
  assert.equal(st.projectiles.length, 1, 'Firing rocket launcher spawns a flying projectile');
  assert.ok(st.soundQueue.some((e) => e.type === 'rocket_fire'));

  // Step simulation until rocket travels ~4 tiles and impacts the boss
  const bossHpBefore = boss.hp;
  const guardHpBefore = splashGuard.hp;
  st.soundQueue.length = 0;
  let exploded = false;
  for (let i = 0; i < 40; i++) {
    stepGame(st, createEmptyInput(), 0.025, 6);
    if (st.explosions.length > 0) {
      exploded = true;
      break;
    }
  }
  assert.equal(exploded, true, 'Rocket projectile must detonate on target impact');
  assert.equal(st.projectiles.length, 0);
  assert.ok(st.soundQueue.some((e) => e.type === 'rocket_explode'));
  assert.ok(
    boss.hp <= bossHpBefore - 240,
    `Direct + splash rocket hit should chunk boss heavily (was ${bossHpBefore}, now ${boss.hp})`
  );
  assert.ok(
    splashGuard.hp < guardHpBefore,
    `Nearby guard should take radial splash damage (was ${guardHpBefore}, now ${splashGuard.hp})`
  );

  // Fire remaining 5 rockets -> 7th attempt clicks empty
  for (let r = 0; r < 5; r++) {
    st.player.weaponPhase = 'idle';
    assert.equal(fireActiveWeapon(st), true);
  }
  assert.equal(st.player.weapons.rocket.mag, 0);
  st.player.weaponPhase = 'idle';
  st.soundQueue.length = 0;
  assert.equal(fireActiveWeapon(st), false);
  assert.ok(st.soundQueue.some((e) => e.type === 'empty_click'));
});

test('Zombie actor walks faster than soldiers, never uses projectiles or ranged attacks, bites in melee reach, and works in Level Editor', async () => {
  const { applyEditorTool } = await import('../components/LevelEditor');

  // Verify every default floor includes zombies
  for (const lv of getDefaultLevels()) {
    const v = validateLevel(lv);
    assert.ok(v.zombieCount >= 2, `${lv.name} should have at least 2 Zombies`);
  }

  // Build an isolated test arena with one Zombie at distance 4.5 tiles from player
  const blank = createBlankLevel(99, 16, 16, 'stone');
  blank.enemies = [];
  // Clear dividing wall so we have a clean unobstructed corridor
  for (let y = 1; y < 15; y++) {
    blank.grid[y][8] = TileType.Empty;
  }
  const withZombie = applyEditorTool(blank, 7, 8, 'zombie');
  assert.equal(validateLevel(withZombie).zombieCount, 1);

  const st = createGameState(withZombie, 0, { phase: 'playing' });
  const zombie = st.enemies.find((e) => e.kind === 'zombie')!;
  assert.ok(zombie, 'Zombie entity should be built');
  assert.equal(zombie.hp, 75);

  // Compare speed against Guard and Enforcer
  const lv1State = createGameState(DEFAULT_LEVEL_1, 0, { phase: 'playing' });
  const guard = lv1State.enemies.find((e) => e.kind === 'guard')!;
  const enforcer = lv1State.enemies.find((e) => e.kind === 'enforcer')!;
  assert.ok(
    zombie.speed > enforcer.speed && zombie.speed > guard.speed,
    `Zombie speed (${zombie.speed}) must exceed Enforcer (${enforcer.speed}) and Guard (${guard.speed})`
  );

  // Position player at (2.5, 8.5) and Zombie at (7.0, 8.5) -> dist = 4.5 tiles
  st.player.x = 2.5;
  st.player.y = 8.5;
  zombie.x = 7.0;
  zombie.y = 8.5;

  // Step 0.5 seconds: zombie alerts and sprints fast toward player, dealing 0 ranged damage and 0 projectiles
  const soundsSeen: string[] = [];
  for (let i = 0; i < 20; i++) {
    stepGame(st, createEmptyInput(), 0.025, 1);
    for (const s of st.soundQueue) soundsSeen.push(s.type);
    st.soundQueue.length = 0;
  }
  const distAfterSprint = Math.hypot(zombie.x - st.player.x, zombie.y - st.player.y);
  assert.ok(
    distAfterSprint < 3.4,
    `Zombie should close distance rapidly (now ${distAfterSprint.toFixed(2)} tiles)`
  );
  assert.equal(st.player.hp, 100, 'Zombie must NOT deal ranged damage while still afar');
  assert.equal(st.projectiles.length, 0, 'Zombie must never spawn projectiles');
  assert.ok(soundsSeen.includes('zombie_alert'), 'Zombie should emit zombie_alert when spotting player');
  assert.ok(!soundsSeen.includes('enemy_fire'), 'Zombie must never emit enemy_fire');

  // Continue stepping until Zombie reaches melee distance and bites the player
  let bitPlayer = false;
  for (let i = 0; i < 100; i++) {
    stepGame(st, createEmptyInput(), 0.025, 1);
    for (const s of st.soundQueue) soundsSeen.push(s.type);
    st.soundQueue.length = 0;
    assert.equal(st.projectiles.length, 0, 'Zombie must never spawn projectiles even while attacking');
    if (st.player.hp < 100) {
      bitPlayer = true;
      break;
    }
  }
  assert.equal(bitPlayer, true, 'Zombie must close into melee distance and bite the player');
  assert.equal(st.player.hp, 85, 'Single zombie bite should deal 15 melee damage');
  assert.ok(soundsSeen.includes('zombie_bite'), 'Zombie bite should emit zombie_bite SFX');
  assert.ok(!soundsSeen.includes('enemy_fire'), 'Zombie must never emit ranged gunfire SFX');
  const distAtBite = Math.hypot(zombie.x - st.player.x, zombie.y - st.player.y);
  assert.ok(distAtBite <= 1.55, `Zombie bite must happen in melee reach (dist=${distAtBite.toFixed(2)})`);

  // Killing the Zombie emits zombie_die and awards 200 score
  st.soundQueue.length = 0;
  damageEnemy(st, zombie, 200, st.player.x, st.player.y);
  assert.equal(zombie.hp, 0);
  assert.equal(zombie.state, 'dying');
  assert.ok(st.soundQueue.some((e) => e.type === 'zombie_die'));
  assert.equal(st.score, 200);
});

test('Zombie damage and melee bite attacks spawn face-accurate blood splatters on nearby solid walls and drip over time', () => {
  const st = createGameState(DEFAULT_LEVEL_1, 0, { phase: 'playing' });
  assert.equal(st.wallDecals.size, 0, 'New level starts with clean walls');

  // Position player and zombie in the stone corridor beside the north/south walls
  const zombie = st.enemies.find((e) => e.kind === 'zombie')!;
  assert.ok(zombie);
  st.player.x = 6.5;
  st.player.y = 2.5;
  zombie.x = 8.5;
  zombie.y = 2.2; // right beside north wall row y=0 and pillar row y=4

  const countDecals = (kind?: 'zombie_blood' | 'bite_blood'): number => {
    let total = 0;
    for (const list of st.wallDecals.values()) {
      for (const d of list) {
        if (!kind || d.kind === kind) total++;
      }
    }
    return total;
  };

  // 1. Damaging the Zombie projects 'zombie_blood' splatters onto nearby walls
  damageEnemy(st, zombie, 25, st.player.x, st.player.y);
  const afterHit = countDecals('zombie_blood');
  assert.ok(
    afterHit >= 1,
    `Damaging a zombie near walls must spawn zombie_blood wall decals (got ${afterHit})`
  );
  // Every splatter must target a solid non-door wall tile with valid UV and face
  for (const list of st.wallDecals.values()) {
    for (const d of list) {
      const tile = st.level.grid[d.mapY][d.mapX];
      assert.notEqual(tile, TileType.Empty);
      assert.notEqual(tile, TileType.Door, 'Wall splatters must never attach to sliding door faces');
      assert.ok(d.u > 0 && d.u < 1);
      assert.ok(d.v > 0 && d.v < 1);
      assert.ok(d.face >= 0 && d.face <= 3);
    }
  }

  // 2. Stepping simulation ages decals to animate gravity dripping
  for (let i = 0; i < 5; i++) {
    stepGame(st, createEmptyInput(), 0.05, 6);
  }
  for (const list of st.wallDecals.values()) {
    for (const d of list) {
      assert.ok(d.age >= 0.24, 'Wall blood splatters should age over time for dripping animation');
    }
  }

  // 3. When the Zombie attacks (bites) the player in melee reach, 'bite_blood' splatters spawn on nearby walls
  st.player.x = 6.6;
  st.player.y = 1.6; // close to north wall (row 0) and west wall (col 5)
  zombie.x = 7.4;
  zombie.y = 1.6;
  zombie.state = 'attack';
  zombie.stateTimer = 0.01;
  zombie.burstRemaining = 1;
  zombie.alerted = true;

  stepGame(st, createEmptyInput(), 0.05, 6);
  const biteCount = countDecals('bite_blood');
  assert.ok(
    biteCount >= 1,
    `Zombie biting player near walls must spawn bite_blood wall decals (got ${biteCount})`
  );
  assert.ok(st.player.hp < 100, 'Zombie bite should also deal melee damage');

  // 4. Killing the Zombie spawns additional fatal blood splatters
  const beforeKill = countDecals('zombie_blood');
  damageEnemy(st, zombie, 200, st.player.x, st.player.y);
  assert.ok(
    countDecals('zombie_blood') > beforeKill,
    'Fatal damage to zombie should spawn additional wall blood splatters'
  );
});

test('All enemy actors have 8 distinct 45-degree viewing positions with accurate chirality and smooth facing rotation', () => {
  // Camera at (0, 0) looking East toward enemy at (5, 0) -> angleToCam = Math.PI
  const camX = 0;
  const camY = 0;
  const ex = 5;
  const ey = 0;

  // Test all 8 exact 45-degree orientations (0..7)
  const cases: Array<[number, number, string]> = [
    [Math.PI, 0, 'Front (0 deg)'],
    [(3 * Math.PI) / 4, 1, 'Front-Right (45 deg)'],
    [Math.PI / 2, 2, 'Right Profile (90 deg)'],
    [Math.PI / 4, 3, 'Back-Right (135 deg)'],
    [0, 4, 'Full Back (180 deg)'],
    [-Math.PI / 4, 5, 'Back-Left (225 deg)'],
    [-Math.PI / 2, 6, 'Left Profile (270 deg)'],
    [(-3 * Math.PI) / 4, 7, 'Front-Left (315 deg)'],
  ];

  for (const [enemyAngle, expectedDir, label] of cases) {
    assert.equal(
      selectEnemyDirection(ex, ey, enemyAngle, camX, camY),
      expectedDir,
      `${label} should map to direction ${expectedDir}`
    );
  }

  // Wrap-around sanity across multiple revolutions and boundary edges
  assert.equal(selectEnemyDirection(ex, ey, Math.PI + Math.PI * 4, camX, camY), 0);
  assert.equal(selectEnemyDirection(ex, ey, -Math.PI - 0.001, camX, camY), 0);
  assert.equal(selectEnemyDirection(ex, ey, Math.PI * 2, camX, camY), 4);

  // Every spawned enemy across all 6 floors starts with a finite numeric facing angle
  for (const [idx, lv] of getDefaultLevels().entries()) {
    const st = createGameState(lv, idx, { phase: 'playing' });
    for (const enemy of st.enemies) {
      assert.equal(Number.isFinite(enemy.angle), true, `${lv.name} enemy ${enemy.id} must have finite angle`);
    }
  }

  // Enemy initially facing away (East = 0) smoothly turns toward player when alerted & winding up
  const st = createGameState(DEFAULT_LEVEL_1, 0, { phase: 'playing' });
  const guard = st.enemies.find((e) => e.kind === 'guard')!;
  st.player.x = 6.5;
  st.player.y = 2.5;
  guard.x = 9.0;
  guard.y = 2.5;
  guard.angle = 0; // facing directly away from player (dir 4 = Back)
  assert.equal(
    selectEnemyDirection(guard.x, guard.y, guard.angle, st.player.x, st.player.y),
    4
  );

  // Alert guard and step simulation -> guard smoothly rotates toward player (dir 0 = Front)
  guard.alerted = true;
  guard.state = 'windup';
  guard.stateTimer = 0.5;
  const seenDirs = new Set<number>();
  for (let i = 0; i < 16; i++) {
    seenDirs.add(
      selectEnemyDirection(guard.x, guard.y, guard.angle, st.player.x, st.player.y)
    );
    stepGame(st, createEmptyInput(), 0.03, 6);
  }
  assert.equal(
    selectEnemyDirection(guard.x, guard.y, guard.angle, st.player.x, st.player.y),
    0,
    'Alerted enemy should rotate smoothly to face the player'
  );
  assert.ok(
    seenDirs.size >= 3,
    `Smooth rotation should sweep through intermediate 45-degree angles (saw ${Array.from(seenDirs).join(',')})`
  );
});

test('C64 SID soundtrack engine provides a complete 16-bar 3-voice Cobra-style pattern and clean mute/mood controls', async () => {
  const {
    C64_PATTERN_LENGTH,
    C64SidMusicPlayer,
    getMusicStepSnapshot,
    midiToHz,
  } = await import('./c64Music');

  assert.equal(C64_PATTERN_LENGTH, 256);
  assert.ok(Math.abs(midiToHz(69) - 440) < 0.001, 'A4 MIDI 69 must equal 440 Hz');
  assert.ok(Math.abs(midiToHz(57) - 220) < 0.001, 'A3 MIDI 57 must equal 220 Hz');

  let bassCount = 0;
  let leadCount = 0;
  let slideCount = 0;
  let arpCount = 0;
  let drumCount = 0;

  for (let i = 0; i < C64_PATTERN_LENGTH; i++) {
    const snap = getMusicStepSnapshot(i);
    assert.equal(snap.step, i);
    assert.equal(snap.bar, Math.floor(i / 16));
    if (snap.bassMidi !== null) {
      assert.ok(snap.bassMidi >= 30 && snap.bassMidi <= 60);
      bassCount++;
    }
    if (snap.leadMidi !== null) {
      assert.ok(snap.leadMidi >= 60 && snap.leadMidi <= 90);
      assert.ok(snap.leadDurSteps >= 1);
      leadCount++;
      if (snap.leadSlideFrom !== null) slideCount++;
    }
    if (snap.arpChord !== null) {
      assert.equal(snap.arpChord.length, 3);
      arpCount++;
    }
    if (snap.drum !== null) drumCount++;
  }

  assert.ok(bassCount >= 140, `Expected driving SID bassline across 16 bars (got ${bassCount})`);
  assert.ok(leadCount >= 80, `Expected heroic SID lead melody across 16 bars (got ${leadCount})`);
  assert.ok(slideCount >= 8, `Expected Galway-style pitch slides on lead (got ${slideCount})`);
  assert.ok(arpCount >= 70, `Expected C64 50Hz chord arpeggios across 16 bars (got ${arpCount})`);
  assert.ok(drumCount >= 200, `Expected continuous SID drum groove (got ${drumCount})`);

  // Verify seamless loop wrap-around
  assert.deepEqual(getMusicStepSnapshot(0), getMusicStepSnapshot(C64_PATTERN_LENGTH));

  // Verify player state transitions safely in Node (without AudioContext)
  const player = new C64SidMusicPlayer();
  assert.equal(player.isEnabled(), true);
  assert.equal(player.getMood(), 'off');
  player.setMood('action');
  assert.equal(player.getMood(), 'action');
  player.setMood('boss');
  assert.equal(player.getMood(), 'boss');
  assert.equal(player.toggleEnabled(), false);
  assert.equal(player.isEnabled(), false);
  assert.equal(player.toggleEnabled(), true);
  player.stop();
});

test('Smooth raycaster lighting builds shadow-accurate corridor lightmaps and dynamic colored point lights', async () => {
  const { buildLevelLightmap, collectDynamicLights, sampleLightmap } = await import('./lighting');

  // Build lightmaps across all 6 campaign floors
  for (const lv of getDefaultLevels()) {
    const lm = buildLevelLightmap(lv);
    assert.ok(lm.lamps.length >= 6, `${lv.name} should have overhead corridor lamps`);
    const sample: [number, number, number] = [0, 0, 0];
    sampleLightmap(lm, lv.playerSpawn.x, lv.playerSpawn.y, sample);
    assert.ok(
      sample[0] > 0.3 && sample[1] > 0.3 && sample[2] > 0.25,
      `${lv.name} spawn should be cleanly illuminated`
    );
    assert.ok(sample[0] <= 1.5 && sample[1] <= 1.5 && sample[2] <= 1.5);
  }

  // Dynamic lights collect muzzle flash, flying rockets, explosions, and enraged Boss aura
  const st = createGameState(DEFAULT_LEVEL_6, 5, { phase: 'playing' });
  const boss = st.enemies.find((e) => e.kind === 'boss')!;
  boss.bossPhase = 3;
  st.player.muzzleFlashTimer = 0.08;
  st.projectiles.push({
    id: 'r-test',
    x: 4.5,
    y: 8.5,
    z: 0.65,
    vx: 10,
    vy: 0,
    vz: 0,
    life: 2.0,
    maxLife: 2.5,
    directDamage: 200,
    splashDamage: 120,
    splashRadius: 2.5,
    trailTimer: 0,
  });
  st.explosions.push({
    id: 'ex-test',
    x: 8.5,
    y: 8.5,
    z: 0.65,
    age: 0.05,
    duration: 0.45,
  });

  const dyn: Array<{ r: number; g: number; b: number; radius: number }> = [];
  collectDynamicLights(st, st.player.x, st.player.y, st.player.angle, false, dyn as never);
  assert.equal(dyn.length, 4, 'Should collect muzzle flash + rocket + explosion + enraged boss lights');
  for (const l of dyn) {
    assert.ok(l.r > 0 && l.radius > 3);
  }
});

test('Full 3D engine supports multi-height floors, jumping, crouching, stair climbing, overhead bridges, vertical look, and elevation editor tools', async () => {
  const { getCeilingHeightAt, getFloorHeightAt, getSupportSurfaceAt } = await import('./levels');
  const { applyEditorTool } = await import('../components/LevelEditor');

  // 1. All 6 default campaign floors have multi-height architecture (stairs/terraces/vaults)
  let totalBridges = 0;
  for (const lv of getDefaultLevels()) {
    assert.ok(lv.floorHeights && lv.ceilingHeights, `${lv.name} must define 3D heightmaps`);
    let minF = Infinity;
    let maxF = -Infinity;
    let maxC = -Infinity;
    for (let y = 0; y < lv.height; y++) {
      for (let x = 0; x < lv.width; x++) {
        if (lv.grid[y][x] === TileType.Empty) {
          const f = getFloorHeightAt(lv, x, y);
          const c = getCeilingHeightAt(lv, x, y);
          if (f < minF) minF = f;
          if (f > maxF) maxF = f;
          if (c > maxC) maxC = c;
        }
      }
    }
    assert.ok(maxF > minF, `${lv.name} must have varied floor elevations`);
    assert.ok(maxC > 2.0, `${lv.name} must have vaulted multi-height ceilings`);
    totalBridges += (lv.bridges ?? []).length;
  }
  assert.ok(totalBridges >= 3, `Campaign must include walkable 3D overhead bridges (got ${totalBridges})`);

  // 2. Build a controlled 3D test arena with stairs (+0.25 -> +0.50), steep cliff (+0.85), and overhead bridge
  const arena = createBlankLevel(77, 16, 16, 'stone');
  arena.enemies = [];
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      arena.floorHeights![y][x] = 0;
    }
  }
  for (let y = 1; y < 15; y++) {
    arena.grid[y][8] = TileType.Empty;
  }
  arena.floorHeights![8][4] = 0.25; // step 1
  arena.floorHeights![8][5] = 0.5;  // step 2
  arena.floorHeights![8][6] = 1.35; // steep cliff (+0.85 jump required)
  arena.ceilingHeights![8][6] = 3.2;
  arena.bridges = [
    {
      id: 'test-bridge',
      x1: 9,
      y1: 7,
      x2: 12,
      y2: 10,
      topZ: 1.0,
      thickness: 0.14,
      railingSides: ['N', 'S'],
    },
  ];
  for (let y = 7; y < 10; y++) {
    for (let x = 9; x < 12; x++) {
      arena.ceilingHeights![y][x] = 3.0;
    }
  }

  // Verify room-over-room bridge support: walking underneath vs standing on top
  const underBridge = getSupportSurfaceAt(arena, 10.5, 8.5, 0.0);
  assert.equal(underBridge.onBridge, false);
  assert.equal(underBridge.floorZ, 0);
  assert.ok(underBridge.ceilZ <= 0.9, 'Under-bridge clearance should be bounded by bridge underside');

  const onBridge = getSupportSurfaceAt(arena, 10.5, 8.5, 1.0);
  assert.equal(onBridge.onBridge, true);
  assert.equal(onBridge.floorZ, 1.0);
  assert.ok(onBridge.ceilZ >= 2.8, 'On-bridge clearance should reach vaulted ceiling');

  // 3. Test vertical physics: stair climbing, steep cliff blocking, jumping, crouching, and vertical pitch
  const st = createGameState(arena, 0, { phase: 'playing' });
  st.player.x = 3.4;
  st.player.y = 8.5;
  st.player.z = 0;
  st.player.angle = 0; // facing East (+X)

  // Walk smoothly up stairs (0 -> 0.25 -> 0.50)
  for (let i = 0; i < 35; i++) {
    const inp = createEmptyInput();
    inp.forward = true;
    stepGame(st, inp, 0.03, 1);
  }
  assert.ok(st.player.x > 5.0 && st.player.x < 6.0, `Player should climb stairs and stop before steep cliff (x=${st.player.x.toFixed(2)})`);
  assert.ok(Math.abs(st.player.z - 0.5) < 0.05, `Player should stand cleanly on +0.5m terrace (z=${st.player.z.toFixed(2)})`);

  // Jump upwards with Space
  const jumpInp = createEmptyInput();
  jumpInp.jumpJustPressed = true;
  stepGame(st, jumpInp, 0.03, 1);
  assert.equal(st.player.grounded, false, 'Jumping must launch player airborne');
  assert.ok(st.player.vz > 2.0, 'Jump must apply positive upward velocity');

  let peakZ = st.player.z;
  for (let i = 0; i < 40; i++) {
    stepGame(st, createEmptyInput(), 0.03, 1);
    if (st.player.z > peakZ) peakZ = st.player.z;
  }
  assert.ok(peakZ > 1.0, `Jump arc should rise well above terrace (peakZ=${peakZ.toFixed(2)})`);
  assert.equal(st.player.grounded, true, 'Gravity must land player back on terrace');

  // Crouch smoothly lowers eyeOffset
  const standEye = st.player.eyeOffset;
  for (let i = 0; i < 15; i++) {
    const crouchInp = createEmptyInput();
    crouchInp.crouchHeld = true;
    stepGame(st, crouchInp, 0.03, 1);
  }
  assert.ok(st.player.eyeOffset < standEye - 0.15, 'Crouching must lower camera eye height');

  // Vertical look pitch updates & clamps cleanly to +/- 1.15 rad
  const lookUpInp = createEmptyInput();
  lookUpInp.mouseDeltaY = -2000;
  stepGame(st, lookUpInp, 0.03, 1);
  assert.ok(st.player.pitch > 0.9 && st.player.pitch <= 1.151, `Pitch up should clamp cleanly (got ${st.player.pitch.toFixed(2)})`);

  const lookDownInp = createEmptyInput();
  lookDownInp.mouseDeltaY = 4000;
  stepGame(st, lookDownInp, 0.03, 1);
  assert.ok(st.player.pitch < -0.9 && st.player.pitch >= -1.151, `Pitch down should clamp cleanly (got ${st.player.pitch.toFixed(2)})`);

  // 4. Level Editor 3D elevation tools (floor_up, floor_down, ceil_up, bridge)
  let edited = applyEditorTool(arena, 3, 3, 'floor_up');
  assert.equal(getFloorHeightAt(edited, 3, 3), 0.25);
  edited = applyEditorTool(edited, 3, 3, 'floor_up');
  assert.equal(getFloorHeightAt(edited, 3, 3), 0.5);
  edited = applyEditorTool(edited, 3, 3, 'floor_down');
  assert.equal(getFloorHeightAt(edited, 3, 3), 0.25);
  const ceilBefore = getCeilingHeightAt(edited, 3, 3);
  edited = applyEditorTool(edited, 3, 3, 'ceil_up');
  assert.ok(getCeilingHeightAt(edited, 3, 3) > ceilBefore);
  const bridgesBefore = (edited.bridges ?? []).length;
  edited = applyEditorTool(edited, 4, 4, 'bridge');
  assert.equal((edited.bridges ?? []).length, bridgesBefore + 1);
  // Toggling bridge on same cell removes it
  edited = applyEditorTool(edited, 4, 4, 'bridge');
  assert.equal((edited.bridges ?? []).length, bridgesBefore);
});

test('All 6 campaign levels and 2-Floor builder template feature true two-story (+1.50m) architecture requiring staircases', async () => {
  const { getFloorHeightAt, getSupportSurfaceAt } = await import('./levels');
  const levelsToCheck = [...getDefaultLevels(), createTwoFloorLevel(7, 'stone')];

  // Helper: 3D step-height-aware BFS over (tx, ty, elevation)
  const canReachExitViaStairs = (lv: typeof DEFAULT_LEVEL_1): { reached: boolean; exitFloorZ: number } => {
    const startX = Math.floor(lv.playerSpawn.x);
    const startY = Math.floor(lv.playerSpawn.y);
    const startZ = getFloorHeightAt(lv, startX, startY);
    const visited = new Set<string>();
    const queue: Array<[number, number, number]> = [[startX, startY, startZ]];
    visited.add(`${startX},${startY},${Math.round(startZ * 100)}`);
    let reached = false;
    let exitFloorZ = 0;

    while (queue.length > 0) {
      const [cx, cy, cz] = queue.shift()!;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= lv.width || ny >= lv.height) continue;
        const t = lv.grid[ny][nx];
        if (t === TileType.ExitSwitch) {
          if (cz >= 1.45) {
            reached = true;
            exitFloorZ = cz;
          }
          continue;
        }
        if (t !== TileType.Empty && t !== TileType.Door) continue;

        const sup = getSupportSurfaceAt(lv, nx + 0.5, ny + 0.5, cz, 0.44);
        const stepUp = sup.floorZ - cz;
        if (stepUp > 0.44) continue; // Cannot climb sheer cliff without stairs
        if (sup.ceilZ - sup.floorZ < 0.88) continue; // Must have standing headroom

        const key = `${nx},${ny},${Math.round(sup.floorZ * 100)}`;
        if (!visited.has(key)) {
          visited.add(key);
          queue.push([nx, ny, sup.floorZ]);
        }
      }
    }
    return { reached, exitFloorZ };
  };

  for (const lv of levelsToCheck) {
    const startZ = getFloorHeightAt(lv, Math.floor(lv.playerSpawn.x), Math.floor(lv.playerSpawn.y));
    assert.equal(startZ, 0, `${lv.name} must spawn player on Ground Floor (1F, 0.0m)`);

    let secondFloorTiles = 0;
    for (let y = 0; y < lv.height; y++) {
      for (let x = 0; x < lv.width; x++) {
        if (lv.grid[y][x] === TileType.Empty && getFloorHeightAt(lv, x, y) >= 1.49) {
          secondFloorTiles++;
        }
      }
    }
    assert.ok(secondFloorTiles >= 12, `${lv.name} must have a full 2nd floor (+1.50m) wing (got ${secondFloorTiles} tiles)`);
    assert.ok(
      (lv.bridges ?? []).some((b) => b.topZ >= 1.49 && b.topZ - b.thickness >= 1.25),
      `${lv.name} must have at least one room-over-room 2nd-floor balcony/skybridge walkable underneath`
    );

    const bfs = canReachExitViaStairs(lv);
    assert.equal(
      bfs.reached,
      true,
      `${lv.name} must have a smooth stair path from 1F spawn to the 2nd-floor (+1.50m) Exit Switch`
    );
    assert.ok(bfs.exitFloorZ >= 1.49, `${lv.name} Exit Switch must sit on the 2nd floor (+1.50m)`);
  }

  // Verify player CANNOT jump directly from 1F (0.0m) onto a 2F (+1.50m) ledge without using stairs
  const cliffMap = createTwoFloorLevel(99, 'stone');
  cliffMap.enemies = [];
  cliffMap.grid[5][10] = TileType.Empty;
  const cliffState = createGameState(cliffMap, 0, { phase: 'playing' });
  cliffState.player.x = 9.5;
  cliffState.player.y = 5.5;
  cliffState.player.z = 0;
  cliffState.player.angle = 0; // facing East into (10, 5) which is at +1.50m

  let maxReachedX = cliffState.player.x;
  for (let i = 0; i < 45; i++) {
    const inp = createEmptyInput();
    inp.forward = true;
    inp.jumpJustPressed = i === 1 || i === 24;
    stepGame(cliffState, inp, 0.03, 1);
    if (cliffState.player.x > maxReachedX) maxReachedX = cliffState.player.x;
  }
  assert.ok(
    maxReachedX < 10.0,
    `Jumping alone must NOT climb directly onto +1.50m 2nd floor without stairs (maxX=${maxReachedX.toFixed(2)})`
  );

  // Verify climbing the actual 6-step Grand North Staircase on Level 1 smoothly reaches 2F (+1.50m)
  const lv1 = createGameState(DEFAULT_LEVEL_1, 0, { phase: 'playing' });
  lv1.enemies = [];
  const startDoor = lv1.doors.get(tileKey(5, 2))!;
  startDoor.openAmount = 1;
  startDoor.state = 'open';
  lv1.player.x = 5.8;
  lv1.player.y = 2.5;
  lv1.player.z = 0;
  lv1.player.angle = 0;

  for (let i = 0; i < 95; i++) {
    const inp = createEmptyInput();
    inp.forward = true;
    stepGame(lv1, inp, 0.03, 1);
  }
  assert.ok(
    lv1.player.x >= 12.0,
    `Player walking up Level 1 Grand Staircase should reach the 2F East Landing (x=${lv1.player.x.toFixed(2)})`
  );
  assert.ok(
    Math.abs(lv1.player.z - 1.5) < 0.05,
    `Player standing at top of stairs must be on 2nd Floor at +1.50m (z=${lv1.player.z.toFixed(2)})`
  );

  // Verify room-over-room 2F Balcony on Level 1: walkable underneath on 1F AND on top on 2F
  const underBalcony = getSupportSurfaceAt(DEFAULT_LEVEL_1, 10.5, 7.5, 0.0);
  assert.equal(underBalcony.onBridge, false);
  assert.equal(underBalcony.floorZ, 0.0);
  assert.ok(underBalcony.ceilZ >= 1.3, `Under 2F balcony clearance must allow standing (got ${underBalcony.ceilZ.toFixed(2)})`);

  const onBalcony = getSupportSurfaceAt(DEFAULT_LEVEL_1, 10.5, 7.5, 1.5);
  assert.equal(onBalcony.onBridge, true);
  assert.equal(onBalcony.floorZ, 1.5);
  assert.ok(onBalcony.ceilZ >= 3.5, `2F balcony headroom must reach vaulted ceiling (got ${onBalcony.ceilZ.toFixed(2)})`);
});

test('Level resizing (10x10..40x40) and Wolfenstein-style Secret Push-Walls work cleanly in editor and 3D simulation', async () => {
  const { applyEditorTool } = await import('../components/LevelEditor');

  // 1. Expanding a level opens old right/bottom border walls, seals new outer perimeter, and preserves spawn/entities
  const base = createBlankLevel(1, 16, 16, 'stone');
  const expanded = resizeLevel(base, 28, 22);
  assert.equal(expanded.width, 28);
  assert.equal(expanded.height, 22);
  assert.equal(expanded.grid.length, 22);
  assert.equal(expanded.grid[0].length, 28);
  assert.equal(expanded.floorHeights?.length, 22);
  assert.equal(expanded.ceilingHeights?.[0].length, 28);
  assert.equal(validateLevel(expanded).valid, true);
  // Old right border (x = 15, y = 2) should now be open empty floor connecting to the new east wing
  assert.equal(expanded.grid[2][15], TileType.Empty);
  // Old bottom border (x = 2, y = 15) should now be open empty floor connecting to the new south wing
  assert.equal(expanded.grid[15][2], TileType.Empty);
  // New outer perimeter must be sealed solid walls
  assert.equal(expanded.grid[0][27], TileType.StoneWall);
  assert.equal(expanded.grid[21][27], TileType.StoneWall);
  assert.equal(expanded.grid[10][27], TileType.StoneWall);
  assert.equal(expanded.grid[21][10], TileType.StoneWall);

  // 2. Clamping respects MIN_LEVEL_SIZE (10) and MAX_LEVEL_SIZE (40)
  const huge = resizeLevel(expanded, 99, 88);
  assert.equal(huge.width, MAX_LEVEL_SIZE);
  assert.equal(huge.height, MAX_LEVEL_SIZE);
  const tiny = resizeLevel(expanded, 4, 5);
  assert.equal(tiny.width, MIN_LEVEL_SIZE);
  assert.equal(tiny.height, MIN_LEVEL_SIZE);
  assert.equal(validateLevel(tiny).valid, true, 'Shrunk map must keep playerSpawn valid on an empty interior tile');

  // 3. Shrinking clips out-of-bounds enemies, pickups, and bridges cleanly
  const twoFloor = createTwoFloorLevel(7, 'stone');
  assert.ok(validateLevel(twoFloor).secretCount >= 1, '2-Floor template should include a secret wall');
  const shrunk2F = resizeLevel(twoFloor, 12, 12);
  assert.equal(validateLevel(shrunk2F).valid, true);
  for (const e of shrunk2F.enemies) {
    assert.ok(e.x >= 1 && e.x < 11 && e.y >= 1 && e.y < 11);
  }
  for (const br of shrunk2F.bridges ?? []) {
    assert.ok(br.x2 <= 11 && br.y2 <= 11);
  }

  // 4. Campaign Floors 1-3 include authentic Secret Push-Walls
  assert.ok(validateLevel(DEFAULT_LEVEL_1).secretCount >= 1);
  assert.ok(validateLevel(DEFAULT_LEVEL_2).secretCount >= 1);
  assert.ok(validateLevel(DEFAULT_LEVEL_3).secretCount >= 1);

  // 5. Level Editor 'secret' brush paints interior tiles only (perimeter stays sealed)
  const beforePerimeter = applyEditorTool(expanded, 0, 5, 'secret');
  assert.equal(beforePerimeter.grid[5][0], TileType.StoneWall, 'Outer perimeter cannot become a secret wall');

  // Place a secret wall at (8, 5) between stone walls on (8, 4) and (8, 6) in expanded map
  let withSecret = applyEditorTool(expanded, 8, 5, 'secret');
  assert.equal(withSecret.grid[5][8], TileType.SecretWall);
  assert.ok(validateLevel(withSecret).secretCount >= 1);

  // 6. Closed Secret Wall disguises as adjacent wall on raycast, blocks movement, and shows NO spoiler prompt
  const st = createGameState(withSecret, 0, { phase: 'playing' });
  st.enemies = [];
  assert.equal(st.totalSecrets, 1);
  assert.equal(st.secretsFound, 0);

  const secretDoor = st.doors.get(tileKey(8, 5));
  assert.ok(secretDoor && secretDoor.isSecret, 'Secret wall should register in doors runtime map');
  assert.equal(secretDoor.secretStyle, TileType.StoneWall, 'Secret wall should auto-match surrounding stone wall');
  assert.equal(isTileSolidForMovement(st.level, st.doors, 8, 5), true, 'Closed secret wall must block movement');

  // Position player directly West of the secret wall facing East
  st.player.x = 7.35;
  st.player.y = 5.5;
  st.player.angle = 0;

  const rayClosed = castRay(st.level, st.doors, st.player.x, st.player.y, 1, 0);
  assert.equal(rayClosed.mapX, 8);
  assert.equal(rayClosed.mapY, 5);
  assert.equal(rayClosed.tile, TileType.StoneWall, 'Raycast on closed secret wall must render disguised wall texture');

  const hudBefore = extractHudSnapshot(st, 1);
  assert.equal(hudBefore.interactPrompt, null, 'Closed secret wall must NOT reveal a spoiler prompt');

  // 7. Pressing [E] triggers secret_open SFX, awards +250 score, slides permanently open, and allows passage
  st.soundQueue.length = 0;
  triggerInteraction(st, 1);
  assert.equal(st.secretsFound, 1);
  assert.equal(st.score, 250);
  assert.equal(secretDoor.discovered, true);
  assert.equal(secretDoor.state, 'opening');
  assert.ok(st.soundQueue.some((s) => s.type === 'secret_open'), 'Opening secret wall must emit secret_open SFX');
  assert.ok(st.statusMessage?.includes('Secret Passage Discovered'), 'Opening secret wall must announce discovery');

  // Step 1.5 seconds so the masonry block finishes retracting permanently into the adjacent wall
  for (let i = 0; i < 60; i++) {
    stepGame(st, createEmptyInput(), 0.025, 1);
  }
  assert.equal(secretDoor.openAmount, 1, 'Secret wall should fully retract');
  assert.equal(secretDoor.state, 'open', 'Secret wall should remain permanently open (never auto-close)');
  assert.equal(isTileSolidForMovement(st.level, st.doors, 8, 5), false, 'Opened secret wall must allow passage');

  const rayOpen = castRay(st.level, st.doors, st.player.x, st.player.y, 1, 0);
  assert.ok(rayOpen.mapX > 8, `Raycast must pass cleanly through opened secret wall (hit x=${rayOpen.mapX})`);
});

test('3D enemy hitboxes distinguish head, body, and leg zones with higher headshot damage, SFX, and 2nd-floor downward headshots', () => {
  const lv = createBlankLevel(1, 16, 16, 'stone');
  // Clear center wall so we have an unobstructed firing range
  for (let y = 1; y < 15; y++) lv.grid[y][8] = TileType.Empty;

  const st = createGameState(lv, 0, { phase: 'playing' });
  const target = st.enemies[0]!;
  assert.ok(target);
  target.kind = 'enforcer';
  target.hp = 145;
  target.maxHp = 145;
  target.radius = 0.34;
  target.height = 1.02;
  target.x = 6.5;
  target.y = 8.5;
  target.z = 0;

  // 1. Verify stacked hitbox geometry & multipliers
  const boxes = getEnemyHitboxes(target);
  assert.ok(boxes.head.radius < boxes.body.radius, 'Head hitbox must be narrower than torso/body hitbox');
  assert.ok(boxes.head.zMin >= boxes.body.zMax - 1e-6, 'Head hitbox sits directly atop body hitbox');
  assert.ok(boxes.head.damageMultiplier > boxes.body.damageMultiplier, 'Headshot multiplier must exceed body multiplier');
  assert.ok(boxes.body.damageMultiplier > boxes.legs.damageMultiplier, 'Body multiplier must exceed leg multiplier');

  // Position player 3.0 tiles West of target facing East (angle = 0)
  st.player.x = 3.5;
  st.player.y = 8.5;
  st.player.z = 0;
  st.player.angle = 0;
  switchWeapon(st, 'pistol'); // 28 base damage, very tight accuracy

  const eyeZ = st.player.z + st.player.eyeOffset; // 0.64m
  const dist = target.x - st.player.x; // 3.0 tiles

  // 2. Leg shot (aim down toward z = 0.18m)
  const legPitch = Math.atan2(0.18 - eyeZ, dist);
  const legHit = intersectRayWithEnemyHitboxes(
    st.player.x,
    st.player.y,
    eyeZ,
    1,
    0,
    Math.tan(legPitch),
    20,
    target,
    legPitch
  );
  assert.equal(legHit?.zone, 'legs');

  st.player.pitch = legPitch;
  const hpBeforeLeg = target.hp;
  assert.equal(fireActiveWeapon(st), true);
  const legDmg = hpBeforeLeg - target.hp;
  assert.equal(st.player.lastHitZone, 'legs');

  // 3. Body shot (aim level at torso z = 0.56m)
  st.player.weaponPhase = 'idle';
  target.x = 6.5;
  target.y = 8.5;
  const bodyPitch = Math.atan2(0.56 - eyeZ, dist);
  st.player.pitch = bodyPitch;
  const hpBeforeBody = target.hp;
  assert.equal(fireActiveWeapon(st), true);
  const bodyDmg = hpBeforeBody - target.hp;
  assert.equal(st.player.lastHitZone, 'body');

  // 4. Headshot (aim up at head center z = 0.88m)
  st.player.weaponPhase = 'idle';
  target.x = 6.5;
  target.y = 8.5;
  st.soundQueue.length = 0;
  const headPitch = Math.atan2(0.88 - eyeZ, dist);
  st.player.pitch = headPitch;
  const hpBeforeHead = target.hp;
  assert.equal(fireActiveWeapon(st), true);
  const headDmg = hpBeforeHead - target.hp;

  assert.equal(st.player.lastHitZone, 'head');
  assert.ok(st.player.headshotBannerTimer > 0, 'Headshot should trigger HEADSHOT callout banner');
  assert.equal(st.headshots, 1, 'Headshot counter should increment');
  assert.ok(st.soundQueue.some((e) => e.type === 'headshot'), 'Headshot should emit headshot SFX');
  assert.ok(
    headDmg > bodyDmg && bodyDmg > legDmg,
    `Expected headshot (${headDmg}) > body (${bodyDmg}) > legs (${legDmg})`
  );
  assert.ok(
    headDmg >= bodyDmg * 2,
    `Headshot damage (${headDmg}) should be at least 2x body damage (${bodyDmg})`
  );

  // 5. Missing horizontally past the narrower head cylinder at head height does NOT register a headshot
  const grazingY = target.y + boxes.head.radius + 0.08; // outside head radius, inside body radius
  const grazeDirX = target.x - st.player.x;
  const grazeDirY = grazingY - st.player.y;
  const grazeLen = Math.hypot(grazeDirX, grazeDirY);
  const grazeHit = intersectRayWithEnemyHitboxes(
    st.player.x,
    st.player.y,
    eyeZ,
    grazeDirX / grazeLen,
    grazeDirY / grazeLen,
    Math.tan(headPitch),
    20,
    target,
    headPitch
  );
  assert.equal(grazeHit, null, 'Shot grazing outside the narrower head hitbox at head height must miss');

  // 6. Firing downward from 2nd Floor (z = 1.50m, eyeZ = 2.14m) onto enemy head scores a top-cap headshot
  const highEyeZ = 1.5 + st.player.eyeOffset;
  const downHeadPitch = Math.atan2((target.z + target.height * 0.92) - highEyeZ, dist);
  const downHit = intersectRayWithEnemyHitboxes(
    st.player.x,
    st.player.y,
    highEyeZ,
    1,
    0,
    Math.tan(downHeadPitch),
    20,
    target,
    downHeadPitch
  );
  assert.equal(downHit?.zone, 'head', 'Firing down from 2F onto enemy crown must register a headshot');

  // 7. Fatal Pistol headshot on a full-health Patrol Guard (65 HP) kills in 1 shot and awards +50 headshot bonus!
  const guardSt = createGameState(lv, 0, { phase: 'playing' });
  const guard = guardSt.enemies[0]!;
  guard.kind = 'guard';
  guard.hp = 65;
  guard.maxHp = 65;
  guard.scoreValue = 150;
  guard.x = 6.5;
  guard.y = 8.5;
  guard.z = 0;
  guardSt.player.x = 3.5;
  guardSt.player.y = 8.5;
  guardSt.player.z = 0;
  guardSt.player.angle = 0;
  switchWeapon(guardSt, 'pistol');
  guardSt.player.pitch = Math.atan2(0.82 - (guardSt.player.z + guardSt.player.eyeOffset), 3.0);
  assert.equal(fireActiveWeapon(guardSt), true);
  assert.equal(guard.hp, 0, 'Single Pistol headshot (70 dmg) should one-shot a 65 HP Patrol Guard');
  assert.equal(guard.state, 'dying');
  assert.equal(guardSt.score, 200, 'Headshot kill should award 150 base + 50 headshot bonus = 200');
  assert.ok(guardSt.statusMessage?.includes('HEADSHOT KILL'), 'Headshot kill should announce bonus');
});





