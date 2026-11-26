import {
  CHASE,
  CUPBOARD,
  NEST_DELIVERY,
  POCKETS,
  SUSPICION,
  VISION,
  WORKTOP_SPOT,
  type Rect,
  type Vec2,
} from '../config';
import { approachAngle, angleOf, circleRectGap, dist, pointInRect, segmentBlocked } from './geometry';
import { type Level } from './level';
import {
  type AttackKind,
  type VisionParams,
  type WorkerPose,
  clampToWorkerWalkable,
  moveWorkerToward,
  pointInAttackZone,
  pointInBroomSweepSlice,
  workerCanSee,
  workerPoseAt,
} from './worker';

export type SharedAlertMode = 'patrol' | 'startle' | 'chase' | 'windup' | 'strike' | 'recover' | 'search' | 'return';

export type SharedAlertState = {
  mode: SharedAlertMode;
  attackKind: AttackKind;
  nextAttackKind: AttackKind;
  closeRangeTimer: number;
  attackPos: Vec2;
  attackYaw: number;
  attackHit: boolean;
  sweepProgress: number;
  timer: number;
  duration: number;
  lastKnownPos: Vec2;
  searchBaseYaw: number;
  caughtTimer: number;
  caughtKind: AttackKind | null;
  alerts: number;
  escapes: number;
  chaseWalkDistance: number;
  attackCounter: number;
};

export type WorkerAIEvent =
  | { type: 'spotted'; pos: Vec2 }
  | { type: 'attackWindup'; kind: AttackKind; pos: Vec2; yaw: number }
  | { type: 'attackStrike'; kind: AttackKind; pos: Vec2; yaw: number; hit: boolean }
  | { type: 'caught'; kind: AttackKind; pos: Vec2 }
  | { type: 'escaped' };

export function createInitialAlertState(): SharedAlertState {
  return {
    mode: 'patrol',
    attackKind: 'stomp',
    nextAttackKind: 'stomp',
    closeRangeTimer: 0,
    attackPos: { x: WORKTOP_SPOT.x, z: WORKTOP_SPOT.z },
    attackYaw: 0,
    attackHit: false,
    sweepProgress: 0,
    timer: 0,
    duration: 0,
    lastKnownPos: { x: WORKTOP_SPOT.x, z: WORKTOP_SPOT.z },
    searchBaseYaw: 0,
    caughtTimer: 0,
    caughtKind: null,
    alerts: 0,
    escapes: 0,
    chaseWalkDistance: 0,
    attackCounter: 0,
  };
}

const cloneV = (v: Vec2): Vec2 => ({ x: v.x, z: v.z });

/** True when `pos` sits inside either safe pocket, the nest alcove, or beneath the cupboard. */
export function pointInCoverVolume(pos: Vec2): boolean {
  for (const r of POCKETS.nest.rects) if (pointInRect(pos, r)) return true;
  for (const r of POCKETS.bread.rects) if (pointInRect(pos, r)) return true;
  if (pointInRect(pos, CUPBOARD.footprint)) return true;
  if (pointInRect(pos, NEST_DELIVERY)) return true;
  return false;
}

/** True when `pos` is inside cover or within `CHASE.nearCoverDistance` of any covered threshold. */
export function pointNearCoverVolume(pos: Vec2): boolean {
  if (pointInCoverVolume(pos)) return true;
  for (const r of POCKETS.nest.rects) if (circleRectGap(pos, 0, r) <= CHASE.nearCoverDistance) return true;
  for (const r of POCKETS.bread.rects) if (circleRectGap(pos, 0, r) <= CHASE.nearCoverDistance) return true;
  return circleRectGap(pos, 0, NEST_DELIVERY) <= CHASE.nearCoverDistance;
}

export type WorkerAIHost = {
  patrolTime: number;
  worker: WorkerPose;
  alert: SharedAlertState;
  suspicion: number;
  ratVisible: boolean;
  detections: number;
  /** Primary target (or exposed rats in multi-rat escort). */
  targets: readonly Vec2[];
  /** Custom per-target cover test; defaults to `pointInCoverVolume`. */
  isInCover?: (pos: Vec2) => boolean;
  /** Custom near-cover test; defaults to `pointNearCoverVolume`. */
  isNearCover?: (pos: Vec2) => boolean;
  level: Level;
  emit: (event: WorkerAIEvent) => void;
};

function firstVisibleTarget(
  pose: { pos: Vec2; yaw: number },
  targets: readonly Vec2[],
  blockers: readonly Rect[],
  vision: VisionParams,
  inCover: (p: Vec2) => boolean,
): Vec2 | null {
  for (const t of targets) {
    if (!inCover(t) && workerCanSee(pose, t, blockers, vision)) return t;
  }
  return null;
}

function closestTargetInfo(
  pose: { pos: Vec2; yaw: number },
  targets: readonly Vec2[],
  blockers: readonly Rect[],
  vision: VisionParams,
  inCover: (p: Vec2) => boolean,
  allowCloseSense: boolean,
): { visibleTarget: Vec2 | null; dMin: number } {
  let visibleTarget: Vec2 | null = null;
  let dMin = Infinity;
  for (const t of targets) {
    if (inCover(t)) continue;
    const d = dist(pose.pos, t);
    const clearSight = !segmentBlocked(pose.pos, t, blockers);
    const inCone = workerCanSee(pose, t, blockers, vision);
    const closeSense = allowCloseSense && clearSight && d < 5.5;
    if (inCone || closeSense) {
      if (d < dMin) {
        dMin = d;
        visibleTarget = t;
      }
    }
  }
  return { visibleTarget, dMin };
}

function beginChase(host: WorkerAIHost, targetPos: Vec2, isFreshSpot: boolean) {
  const a = host.alert;
  a.lastKnownPos = cloneV(targetPos);
  a.caughtTimer = 0;
  a.caughtKind = null;
  a.closeRangeTimer = 0;
  if (isFreshSpot) {
    a.alerts++;
    a.nextAttackKind = 'stomp';
    a.mode = 'startle';
    a.timer = CHASE.startleDuration;
    a.duration = CHASE.startleDuration;
    host.emit({ type: 'spotted', pos: cloneV(host.worker.pos) });
  } else {
    a.mode = 'chase';
    a.timer = 0;
    a.duration = 0;
  }
}

function startAttack(host: WorkerAIHost, targetPos: Vec2, dToTarget: number, kind: AttackKind) {
  const { level, alert: a } = host;
  const toTargetYaw = angleOf({ x: targetPos.x - host.worker.pos.x, z: targetPos.z - host.worker.pos.z });
  a.attackCounter++;
  a.closeRangeTimer = 0;
  a.attackKind = kind;
  a.nextAttackKind = kind === 'stomp' ? 'broom' : 'stomp';
  a.attackYaw = toTargetYaw;
  a.attackHit = false;
  a.sweepProgress = 0;
  if (kind === 'stomp') {
    const lunge = Math.min(dToTarget, CHASE.stompMaxLunge);
    const rawPos = {
      x: host.worker.pos.x + Math.cos(toTargetYaw) * lunge,
      z: host.worker.pos.z + Math.sin(toTargetYaw) * lunge,
    };
    const clamped = clampToWorkerWalkable(rawPos, level.workerBlockers);
    a.attackPos = segmentBlocked(host.worker.pos, clamped, level.sightBlockers) ? cloneV(host.worker.pos) : clamped;
    a.timer = CHASE.stompWindup;
    a.duration = CHASE.stompWindup;
  } else {
    a.attackPos = cloneV(host.worker.pos);
    a.timer = CHASE.broomWindup;
    a.duration = CHASE.broomWindup;
  }
  a.mode = 'windup';
  host.worker = { ...host.worker, yaw: toTargetYaw };
  host.emit({ type: 'attackWindup', kind, pos: cloneV(a.attackPos), yaw: a.attackYaw });
}

export function stepWorkerAI(host: WorkerAIHost, dt: number) {
  const { level, alert: a, targets } = host;
  const inCover = host.isInCover ?? pointInCoverVolume;
  const nearCover = host.isNearCover ?? pointNearCoverVolume;

  if (a.mode === 'patrol') {
    host.patrolTime += dt;
    host.worker = workerPoseAt(host.patrolTime);
    const spotted = firstVisibleTarget(host.worker, targets, level.sightBlockers, VISION, inCover);
    host.ratVisible = spotted !== null;
    if (host.ratVisible) host.suspicion = Math.min(1, host.suspicion + dt / SUSPICION.grace);
    else host.suspicion = Math.max(0, host.suspicion - SUSPICION.drainRate * dt);
    if (host.suspicion >= 1 - 1e-6 && spotted) {
      host.suspicion = 1;
      beginChase(host, spotted, true);
    }
    return;
  }

  const alertVision: VisionParams = { range: CHASE.visionRange, halfAngle: CHASE.visionHalfAngle };
  const { visibleTarget, dMin } = closestTargetInfo(
    host.worker,
    targets,
    level.sightBlockers,
    alertVision,
    inCover,
    a.mode === 'chase',
  );
  host.ratVisible = visibleTarget !== null;

  if (a.mode === 'startle') {
    const aimPos = visibleTarget ?? a.lastKnownPos;
    const toTarget = angleOf({ x: aimPos.x - host.worker.pos.x, z: aimPos.z - host.worker.pos.z });
    host.worker = { ...host.worker, yaw: approachAngle(host.worker.yaw, toTarget, CHASE.turnRate * 1.5 * dt) };
    if (visibleTarget) a.lastKnownPos = cloneV(visibleTarget);
    a.timer -= dt;
    if (a.timer <= 0) {
      a.mode = 'chase';
      a.timer = 0;
      a.duration = 0;
    }
    return;
  }

  if (a.mode === 'chase') {
    host.suspicion = 1;
    if (visibleTarget) {
      a.lastKnownPos = cloneV(visibleTarget);
    }

    if (visibleTarget && dMin <= CHASE.strikeTriggerRange) {
      const intendedKind: AttackKind = nearCover(visibleTarget) ? 'broom' : a.nextAttackKind;
      if (intendedKind === 'broom') {
        startAttack(host, visibleTarget, dMin, 'broom');
        return;
      }
      if (dMin <= CHASE.stompPreferRange) {
        startAttack(host, visibleTarget, dMin, 'stomp');
        return;
      }
      a.closeRangeTimer += dt;
      if (a.closeRangeTimer >= CHASE.stompCloseTimeout) {
        startAttack(host, visibleTarget, dMin, 'broom');
        return;
      }
    } else {
      a.closeRangeTimer = 0;
    }

    const clampedTarget = clampToWorkerWalkable(a.lastKnownPos, level.workerBlockers);
    const stepRes = moveWorkerToward(host.worker.pos, clampedTarget, CHASE.chaseSpeed, dt, level.workerBlockers);
    a.chaseWalkDistance += stepRes.moved;
    const desiredYaw = visibleTarget
      ? angleOf({ x: visibleTarget.x - host.worker.pos.x, z: visibleTarget.z - host.worker.pos.z })
      : (stepRes.moveYaw ?? host.worker.yaw);
    host.worker = {
      ...host.worker,
      pos: stepRes.pos,
      yaw: approachAngle(host.worker.yaw, desiredYaw, CHASE.turnRate * dt),
      walkDistance: a.chaseWalkDistance,
    };

    const distToTarget = dist(host.worker.pos, clampedTarget);
    if (!host.ratVisible && (distToTarget < 0.75 || stepRes.moved < 0.015)) {
      a.mode = 'search';
      a.timer = CHASE.searchDuration;
      a.duration = CHASE.searchDuration;
      a.searchBaseYaw =
        dist(host.worker.pos, a.lastKnownPos) > 0.2
          ? angleOf({ x: a.lastKnownPos.x - host.worker.pos.x, z: a.lastKnownPos.z - host.worker.pos.z })
          : host.worker.yaw;
    }
    return;
  }

  if (a.mode === 'windup') {
    host.suspicion = 1;
    a.timer -= dt;
    if (a.timer <= 0) {
      a.mode = 'strike';
      const strikeDur = a.attackKind === 'stomp' ? CHASE.stompStrike : CHASE.broomStrike;
      a.timer = strikeDur;
      a.duration = strikeDur;
      a.sweepProgress = 0;
      a.attackHit = false;
      if (a.attackKind === 'stomp') {
        const hitPos =
          targets.find((t) => !inCover(t) && pointInAttackZone('stomp', a.attackPos, a.attackYaw, t, level.sightBlockers)) ?? null;
        const hit = hitPos !== null;
        a.attackHit = hit;
        host.emit({ type: 'attackStrike', kind: 'stomp', pos: cloneV(a.attackPos), yaw: a.attackYaw, hit });
        if (hit && hitPos) {
          host.detections++;
          a.caughtTimer = CHASE.caughtFreezeDuration;
          a.caughtKind = 'stomp';
          host.emit({ type: 'caught', kind: 'stomp', pos: cloneV(hitPos) });
        }
      }
    }
    return;
  }

  if (a.mode === 'strike') {
    host.suspicion = 1;
    if (a.attackKind === 'broom' && !a.attackHit) {
      const prevU = a.sweepProgress;
      a.timer -= dt;
      const nextU = Math.min(1, 1 - Math.max(0, a.timer) / Math.max(1e-6, a.duration));
      a.sweepProgress = nextU;
      const hitPos =
        targets.find(
          (t) =>
            !inCover(t) && pointInBroomSweepSlice(a.attackPos, a.attackYaw, prevU, nextU, t, level.sightBlockers),
        ) ?? null;
      if (hitPos) {
        a.attackHit = true;
        host.detections++;
        a.caughtTimer = CHASE.caughtFreezeDuration;
        a.caughtKind = 'broom';
        host.emit({ type: 'attackStrike', kind: 'broom', pos: cloneV(a.attackPos), yaw: a.attackYaw, hit: true });
        host.emit({ type: 'caught', kind: 'broom', pos: cloneV(hitPos) });
        return;
      }
      if (a.timer <= 0) {
        host.emit({ type: 'attackStrike', kind: 'broom', pos: cloneV(a.attackPos), yaw: a.attackYaw, hit: false });
        a.mode = 'recover';
        a.timer = CHASE.broomRecover;
        a.duration = CHASE.broomRecover;
      }
      return;
    }

    a.timer -= dt;
    if (a.timer <= 0) {
      a.mode = 'recover';
      const recDur = a.attackKind === 'stomp' ? CHASE.stompRecover : CHASE.broomRecover;
      a.timer = recDur;
      a.duration = recDur;
    }
    return;
  }

  if (a.mode === 'recover') {
    host.suspicion = 1;
    if (visibleTarget) a.lastKnownPos = cloneV(visibleTarget);
    a.timer -= dt;
    if (a.timer <= 0) {
      if (visibleTarget) {
        a.mode = 'chase';
        a.timer = 0;
        a.duration = 0;
      } else {
        a.mode = 'search';
        a.timer = CHASE.searchDuration;
        a.duration = CHASE.searchDuration;
        a.searchBaseYaw = host.worker.yaw;
      }
    }
    return;
  }

  if (a.mode === 'search') {
    if (visibleTarget) {
      host.suspicion = 1;
      beginChase(host, visibleTarget, false);
      return;
    }
    a.timer -= dt;
    const frac = Math.max(0, a.timer / Math.max(0.01, a.duration));
    host.suspicion = Math.max(0.15, frac * 0.85);
    const elapsed = a.duration - Math.max(0, a.timer);
    const sweepYaw = a.searchBaseYaw + Math.sin(elapsed * 2.3) * CHASE.searchSweepAngle;
    host.worker = { ...host.worker, yaw: approachAngle(host.worker.yaw, sweepYaw, CHASE.turnRate * 0.65 * dt) };

    if (a.timer <= 0) {
      a.escapes++;
      a.mode = 'return';
      a.timer = 0;
      a.duration = 0;
      host.suspicion = 0;
      host.emit({ type: 'escaped' });
    }
    return;
  }

  if (a.mode === 'return') {
    const returnSeen = firstVisibleTarget(host.worker, targets, level.sightBlockers, VISION, inCover);
    host.ratVisible = returnSeen !== null;
    if (returnSeen) {
      host.suspicion = Math.min(1, host.suspicion + dt / (SUSPICION.grace * 0.75));
      if (host.suspicion >= 1 - 1e-6) {
        host.suspicion = 1;
        beginChase(host, returnSeen, true);
        return;
      }
    } else {
      host.suspicion = Math.max(0, host.suspicion - SUSPICION.drainRate * dt);
    }

    const stepRes = moveWorkerToward(host.worker.pos, WORKTOP_SPOT, CHASE.returnSpeed, dt, level.workerBlockers);
    a.chaseWalkDistance += stepRes.moved;
    const desiredYaw = stepRes.moveYaw ?? workerPoseAt(0).yaw;
    host.worker = {
      ...host.worker,
      pos: stepRes.pos,
      yaw: approachAngle(host.worker.yaw, desiredYaw, CHASE.turnRate * 0.7 * dt),
      walkDistance: a.chaseWalkDistance,
    };
    if (dist(host.worker.pos, WORKTOP_SPOT) < 0.6) {
      a.mode = 'patrol';
      host.patrolTime = 0;
      host.worker = workerPoseAt(0);
      host.suspicion = 0;
    }
  }
}
