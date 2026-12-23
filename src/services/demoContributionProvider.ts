import type {
  ContributionEventInput,
  ContributionProvider,
  SyncBatchResult,
} from '../contracts';

interface DemoBatchDefinition {
  label: string;
  events: ContributionEventInput[];
}

const DEMO_BATCHES: DemoBatchDefinition[] = [
  {
    label: 'Demo Sprint 1 · Initial Feature Branch',
    events: [
      {
        externalKey: 'demo_s1_commit_1',
        source: 'demo',
        type: 'commit',
        occurredAt: '2026-12-20T09:15:00Z',
        dayKey: '2026-12-20',
        repository: 'alza/devtown-web',
        summary: 'Add isometric coordinate projection helpers',
      },
      {
        externalKey: 'demo_s1_commit_2',
        source: 'demo',
        type: 'commit',
        occurredAt: '2026-12-20T11:30:00Z',
        dayKey: '2026-12-20',
        repository: 'alza/devtown-web',
        summary: 'Implement building footprint collision checks',
      },
      {
        externalKey: 'demo_s1_pr_open_1',
        source: 'demo',
        type: 'pr_opened',
        occurredAt: '2026-12-20T14:00:00Z',
        dayKey: '2026-12-20',
        repository: 'alza/devtown-web',
        summary: 'PR #12: Starter Town Hall placement flow',
      },
      {
        externalKey: 'demo_s1_pr_merge_1',
        source: 'demo',
        type: 'pr_merged',
        occurredAt: '2026-12-20T16:45:00Z',
        dayKey: '2026-12-20',
        repository: 'alza/devtown-web',
        summary: 'Merged PR #12 into main',
      },
      {
        externalKey: 'demo_s1_review_1',
        source: 'demo',
        type: 'pr_review',
        occurredAt: '2026-12-20T17:10:00Z',
        dayKey: '2026-12-20',
        repository: 'alza/devtown-api',
        summary: 'Reviewed PR #4: Idempotent transaction ledger',
      },
      {
        externalKey: 'demo_s1_bonus_1',
        source: 'demo',
        type: 'active_day_bonus',
        occurredAt: '2026-12-20T23:00:00Z',
        dayKey: '2026-12-20',
        repository: 'alza/devtown-web',
        summary: 'Consistent coding day bonus',
      },
    ],
  },
  {
    label: 'Demo Sprint 2 · River Crossing & QA',
    events: [
      {
        externalKey: 'demo_s2_commit_1',
        source: 'demo',
        type: 'commit',
        occurredAt: '2026-12-21T09:40:00Z',
        dayKey: '2026-12-21',
        repository: 'alza/devtown-web',
        summary: 'Add water terrain checks for bridges',
      },
      {
        externalKey: 'demo_s2_commit_2',
        source: 'demo',
        type: 'commit',
        occurredAt: '2026-12-21T10:50:00Z',
        dayKey: '2026-12-21',
        repository: 'alza/devtown-web',
        summary: 'Add animated citizens following connected paths',
      },
      {
        externalKey: 'demo_s2_issue_1',
        source: 'demo',
        type: 'issue_resolved',
        occurredAt: '2026-12-21T13:20:00Z',
        dayKey: '2026-12-21',
        repository: 'alza/devtown-web',
        summary: 'Closed #28: Prevent duplicate reward ingestion',
      },
      {
        externalKey: 'demo_s2_review_1',
        source: 'demo',
        type: 'pr_review',
        occurredAt: '2026-12-21T15:05:00Z',
        dayKey: '2026-12-21',
        repository: 'alza/devtown-api',
        summary: 'Reviewed PR #9: GitHub rate-limit backoff',
      },
      {
        externalKey: 'demo_s2_pr_merge_1',
        source: 'demo',
        type: 'pr_merged',
        occurredAt: '2026-12-21T18:10:00Z',
        dayKey: '2026-12-21',
        repository: 'alza/devtown-web',
        summary: 'Merged PR #31: Building upgrade tiers',
      },
      {
        externalKey: 'demo_s2_bonus_1',
        source: 'demo',
        type: 'active_day_bonus',
        occurredAt: '2026-12-21T23:00:00Z',
        dayKey: '2026-12-21',
        repository: 'alza/devtown-web',
        summary: 'Consistent coding day bonus',
      },
    ],
  },
  {
    label: 'Demo Sprint 3 · v1.0 Release Milestone',
    events: [
      {
        externalKey: 'demo_s3_commit_1',
        source: 'demo',
        type: 'commit',
        occurredAt: '2026-12-22T09:00:00Z',
        dayKey: '2026-12-22',
        repository: 'alza/devtown-web',
        summary: 'Polish dusk lantern lighting pass',
      },
      {
        externalKey: 'demo_s3_commit_2',
        source: 'demo',
        type: 'commit',
        occurredAt: '2026-12-22T11:15:00Z',
        dayKey: '2026-12-22',
        repository: 'alza/devtown-web',
        summary: 'Add territory expansion validation',
      },
      {
        externalKey: 'demo_s3_issue_1',
        source: 'demo',
        type: 'issue_resolved',
        occurredAt: '2026-12-22T14:15:00Z',
        dayKey: '2026-12-22',
        repository: 'alza/devtown-web',
        summary: 'Closed #44: Smooth zoom clamping near bounds',
      },
      {
        externalKey: 'demo_s3_release_1',
        source: 'demo',
        type: 'release',
        occurredAt: '2026-12-22T17:30:00Z',
        dayKey: '2026-12-22',
        repository: 'alza/devtown-web',
        summary: 'Released v1.0.0 — Playable Isometric City',
      },
      {
        externalKey: 'demo_s3_review_1',
        source: 'demo',
        type: 'pr_review',
        occurredAt: '2026-12-22T19:00:00Z',
        dayKey: '2026-12-22',
        repository: 'alza/devtown-api',
        summary: 'Reviewed PR #15: Prisma migration constraints',
      },
      {
        externalKey: 'demo_s3_bonus_1',
        source: 'demo',
        type: 'active_day_bonus',
        occurredAt: '2026-12-22T23:00:00Z',
        dayKey: '2026-12-22',
        repository: 'alza/devtown-web',
        summary: 'Consistent coding day bonus',
      },
    ],
  },
  {
    label: 'Demo Sprint 4 · Scale & Community Hub',
    events: [
      {
        externalKey: 'demo_s4_commit_1',
        source: 'demo',
        type: 'commit',
        occurredAt: '2026-12-23T08:15:00Z',
        dayKey: '2026-12-23',
        repository: 'alza/devtown-web',
        summary: 'Optimize citizen pathfinding neighbor graph',
      },
      {
        externalKey: 'demo_s4_commit_2',
        source: 'demo',
        type: 'commit',
        occurredAt: '2026-12-23T09:05:00Z',
        dayKey: '2026-12-23',
        repository: 'alza/devtown-web',
        summary: 'Add JSON city backup export and import validation',
      },
      {
        externalKey: 'demo_s4_pr_open_1',
        source: 'demo',
        type: 'pr_opened',
        occurredAt: '2026-12-23T10:30:00Z',
        dayKey: '2026-12-23',
        repository: 'alza/devtown-web',
        summary: 'PR #52: Neighbor town read-only visit mode',
      },
      {
        externalKey: 'demo_s4_pr_merge_1',
        source: 'demo',
        type: 'pr_merged',
        occurredAt: '2026-12-23T12:00:00Z',
        dayKey: '2026-12-23',
        repository: 'alza/devtown-web',
        summary: 'Merged PR #52 into main',
      },
      {
        externalKey: 'demo_s4_release_1',
        source: 'demo',
        type: 'release',
        occurredAt: '2026-12-23T14:30:00Z',
        dayKey: '2026-12-23',
        repository: 'alza/devtown-web',
        summary: 'Released v1.1.0 — Community District Update',
      },
      {
        externalKey: 'demo_s4_bonus_1',
        source: 'demo',
        type: 'active_day_bonus',
        occurredAt: '2026-12-23T18:00:00Z',
        dayKey: '2026-12-23',
        repository: 'alza/devtown-web',
        summary: 'Consistent coding day bonus',
      },
    ],
  },
];

/**
 * Explicitly labeled deterministic demo contribution provider.
 * Never claims to read real GitHub activity; mirrors the ContributionProvider
 * contract used by the future NestJS GitHub OAuth/GraphQL backend.
 */
export class DemoContributionProvider implements ContributionProvider {
  readonly id = 'demo-provider-v1';
  readonly label = 'Demo Mode Contribution Feed';
  readonly isDemo = true;

  getAvailableBatchCount(): number {
    return DEMO_BATCHES.length;
  }

  async fetchBatch(batchIndex: number): Promise<SyncBatchResult> {
    const safeIdx = Math.max(0, Math.min(DEMO_BATCHES.length - 1, batchIndex));
    const batch = DEMO_BATCHES[safeIdx];
    return {
      batchLabel: batch.label,
      source: 'demo',
      events: batch.events.map((e) => ({ ...e })),
      isDemo: true,
      notice:
        'Simulated demo contribution batch. Connect the NestJS backend with GitHub OAuth to sync real contributions.',
    };
  }
}

export const demoContributionProvider = new DemoContributionProvider();
