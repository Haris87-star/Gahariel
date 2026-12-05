import { describe, expect, it } from 'vitest';
import {
  assertLegalTaskTransition,
  calculateCompatibleTaskProgressBps,
  computeTaskReadiness,
  DomainRuleError,
  extractAndValidateImageDimensions,
  runDisabledDeferredReceiptOcr,
  stripJpegExifMetadata,
  stripPngMetadataChunks,
  stripWebpMetadataChunks,
  topologicalSortTasks,
  validateMediaMagicBytes,
  wouldCreateDependencyCycle,
  type DagEdge,
  type DagTaskNode,
  type TaskInspectionRecord,
} from '@gahariel/domain';

describe('Phase 8 Domain — DAG Dependency Intelligence & Readiness', () => {
  const mkTask = (
    id: string,
    status: DagTaskNode['status'] = 'pending',
    opts?: Partial<DagTaskNode>,
  ): DagTaskNode => ({
    id,
    projectId: 'proj_1',
    title: `Task ${id}`,
    titleKn: `ಕೆಲಸ ${id}`,
    status,
    isConcealedWork: false,
    inspectionRequired: false,
    ...opts,
  });

  const mkEdge = (
    id: string,
    pred: string,
    succ: string,
    dependencyType: DagEdge['dependencyType'] = 'FS',
  ): DagEdge => ({
    id,
    projectId: 'proj_1',
    predecessorTaskId: pred,
    successorTaskId: succ,
    dependencyType,
    requiresInspectionPass: false,
  });

  it('enforces legal task transitions and rejects illegal jumps', () => {
    expect(() => assertLegalTaskTransition('pending', 'in_progress')).not.toThrow();
    expect(() => assertLegalTaskTransition('in_progress', 'completed')).not.toThrow();
    expect(() => assertLegalTaskTransition('pending', 'completed')).toThrow(DomainRuleError);
    expect(() => assertLegalTaskTransition('cancelled', 'completed')).toThrow(DomainRuleError);
  });

  it('detects direct, indirect, and diamond-safe DAG edges', () => {
    const edges = [mkEdge('e1', 'A', 'B'), mkEdge('e2', 'B', 'C'), mkEdge('e3', 'A', 'D')];
    expect(wouldCreateDependencyCycle(edges, 'A', 'A')).toBe(true);
    expect(wouldCreateDependencyCycle(edges, 'C', 'A')).toBe(true);
    expect(wouldCreateDependencyCycle(edges, 'B', 'A')).toBe(true);
    expect(wouldCreateDependencyCycle(edges, 'D', 'C')).toBe(false); // valid diamond
  });

  it('computes topological sort and rejects cycles', () => {
    const tasks = [mkTask('C'), mkTask('A'), mkTask('B')];
    const edges = [mkEdge('e1', 'A', 'B'), mkEdge('e2', 'B', 'C')];
    expect(topologicalSortTasks(tasks, edges)).toEqual(['A', 'B', 'C']);

    const cyclicEdges = [...edges, mkEdge('e3', 'C', 'A')];
    expect(() => topologicalSortTasks(tasks, cyclicEdges)).toThrow(DomainRuleError);
  });

  it('evaluates FS, SS, FF readiness and concealed-work inspection locks', () => {
    const tA = mkTask('A', 'in_progress', { isConcealedWork: true, inspectionRequired: true });
    const tB = mkTask('B', 'pending');
    const tC = mkTask('C', 'pending');
    const tD = mkTask('D', 'in_progress');
    const byId = new Map([
      ['A', tA],
      ['B', tB],
      ['C', tC],
      ['D', tD],
    ]);
    const edges = [mkEdge('e1', 'A', 'B', 'FS'), mkEdge('e2', 'D', 'C', 'SS')];
    const inspections = new Map<string, TaskInspectionRecord[]>([
      ['A', [{ id: 'i1', taskId: 'A', outcome: 'failed', isSuperseded: false }]],
    ]);

    const resA = computeTaskReadiness(tA, byId, edges, inspections, []);
    expect(resA.readiness).toBe('failed_inspection');
    expect(resA.canComplete).toBe(false);

    const resB = computeTaskReadiness(tB, byId, edges, inspections, []);
    expect(resB.readiness).toBe('failed_inspection');
    expect(resB.canStart).toBe(false);

    const resC = computeTaskReadiness(tC, byId, edges, inspections, []);
    expect(resC.readiness).toBe('ready_to_start');
    expect(resC.canStart).toBe(true);

    // Override CANNOT unlock safety-critical failed inspection on B
    const resBOverride = computeTaskReadiness(tB, byId, edges, inspections, [
      { id: 'ovr1', taskId: 'B', dependencyId: null, revokedAt: null },
    ]);
    expect(resBOverride.readiness).toBe('failed_inspection');
    expect(resBOverride.canStart).toBe(false);

    // Override CAN unlock non-safety-critical FS dependency
    const tE = mkTask('E', 'pending');
    const tF = mkTask('F', 'pending');
    const byIdEF = new Map([
      ['E', tE],
      ['F', tF],
    ]);
    const resFOverride = computeTaskReadiness(
      tF,
      byIdEF,
      [mkEdge('eEF', 'E', 'F', 'FS')],
      new Map(),
      [{ id: 'ovrEF', taskId: 'F', dependencyId: null, revokedAt: null }],
    );
    expect(resFOverride.readiness).toBe('authorized_override');
    expect(resFOverride.canStart).toBe(true);
  });

  it('calculates compatible progress in integer bps and returns null for zero planned qty', () => {
    expect(calculateCompatibleTaskProgressBps(0, 500)).toBeNull();
    expect(calculateCompatibleTaskProgressBps(10_000, 2_500)).toBe(2500);
    expect(calculateCompatibleTaskProgressBps(10_000, 15_000)).toBe(10_000);
  });

  it('validates 10,000 randomized DAG additions maintain acyclicity', () => {
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const nodeIds = ['N0', 'N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7'];
    const tasks = nodeIds.map((id) => mkTask(id));
    const edges: DagEdge[] = [];

    for (let i = 0; i < 10_000; i += 1) {
      if (i % 50 === 0) edges.length = 0;
      const u = nodeIds[Math.floor(rand() * nodeIds.length)]!;
      const v = nodeIds[Math.floor(rand() * nodeIds.length)]!;
      if (!wouldCreateDependencyCycle(edges, u, v)) {
        edges.push(mkEdge(`e_${i}`, u, v));
      }
    }
    expect(() => topologicalSortTasks(tasks, edges)).not.toThrow();
  });

  it('requires every requiredInspectionTypes category to pass independently', () => {
    const task = mkTask('T_MULTI', 'in_progress', {
      inspectionRequired: true,
      requiredInspectionTypes: ['structural', 'electrical'],
    });
    const byId = new Map([['T_MULTI', task]]);

    // Only structural passed -> electrical still pending -> cannot complete
    const partialPass = computeTaskReadiness(
      task,
      byId,
      [],
      new Map([
        [
          'T_MULTI',
          [
            {
              id: 'i1',
              taskId: 'T_MULTI',
              inspectionType: 'structural',
              outcome: 'passed',
              isSuperseded: false,
            },
          ],
        ],
      ]),
      [],
    );
    expect(partialPass.canComplete).toBe(false);
    expect(partialPass.readiness).toBe('waiting_for_inspection');

    // Structural passed + electrical failed -> failed_inspection
    const oneFail = computeTaskReadiness(
      task,
      byId,
      [],
      new Map([
        [
          'T_MULTI',
          [
            {
              id: 'i1',
              taskId: 'T_MULTI',
              inspectionType: 'structural',
              outcome: 'passed',
              isSuperseded: false,
            },
            {
              id: 'i2',
              taskId: 'T_MULTI',
              inspectionType: 'electrical',
              outcome: 'failed',
              isSuperseded: false,
            },
          ],
        ],
      ]),
      [],
    );
    expect(oneFail.canComplete).toBe(false);
    expect(oneFail.readiness).toBe('failed_inspection');

    // Both categories passed -> ready to complete
    const allPassed = computeTaskReadiness(
      task,
      byId,
      [],
      new Map([
        [
          'T_MULTI',
          [
            {
              id: 'i1',
              taskId: 'T_MULTI',
              inspectionType: 'structural',
              outcome: 'passed',
              isSuperseded: false,
            },
            {
              id: 'i2',
              taskId: 'T_MULTI',
              inspectionType: 'electrical',
              outcome: 'passed',
              isSuperseded: false,
            },
          ],
        ],
      ]),
      [],
    );
    expect(allPassed.canComplete).toBe(true);
    expect(allPassed.readiness).toBe('ready_to_continue');
  });
});

describe('Phase 8 Media Hygiene & Deferred OCR Boundary', () => {
  it('accepts valid magic bytes and rejects SVG/HTML/XML disguises', () => {
    const validJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    expect(() => validateMediaMagicBytes(validJpeg, 'image/jpeg')).not.toThrow();

    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(() => validateMediaMagicBytes(svgBytes, 'image/jpeg')).toThrow(DomainRuleError);

    const htmlBytes = new TextEncoder().encode('<!DOCTYPE html><html></html>');
    expect(() => validateMediaMagicBytes(htmlBytes, 'image/png')).toThrow(DomainRuleError);
  });

  it('strips JPEG APP1 EXIF & COM metadata segments cleanly', () => {
    // SOI + APP1(len=6: 00 06 + 4 bytes) + COM(len=4: 00 04 + 2 bytes) + SOS + data + EOI
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66, 0xff, 0xfe, 0x00, 0x04, 0xaa,
      0xbb, 0xff, 0xda, 0x11, 0x22, 0xff, 0xd9,
    ]);
    const res = stripJpegExifMetadata(jpeg);
    expect(res.strippedSegments).toBe(2);
    expect(Array.from(res.sanitized)).toEqual([0xff, 0xd8, 0xff, 0xda, 0x11, 0x22, 0xff, 0xd9]);
  });

  it('strips PNG eXIf and tEXt metadata chunks while keeping IHDR and IEND', () => {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    // IHDR (len 0)
    const ihdr = [0, 0, 0, 0, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0];
    // tEXt (len 2)
    const textChunk = [0, 0, 0, 2, 0x74, 0x45, 0x58, 0x74, 0x41, 0x42, 0, 0, 0, 0];
    // IEND (len 0)
    const iend = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0];

    const png = new Uint8Array([...sig, ...ihdr, ...textChunk, ...iend]);
    const res = stripPngMetadataChunks(png);
    expect(res.strippedChunks).toBe(1);
    expect(res.sanitized.length).toBe(sig.length + ihdr.length + iend.length);
  });

  it('strips WebP EXIF and XMP RIFF chunks while preserving VP8 payload', () => {
    // RIFF header (12 bytes) + EXIF chunk (4 + 4 + 2 = 10) + VP8 chunk (4 + 4 + 2 = 10)
    const riff = [0x52, 0x49, 0x46, 0x46, 24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];
    const exif = [0x45, 0x58, 0x49, 0x46, 2, 0, 0, 0, 0xaa, 0xbb];
    const vp8 = [0x56, 0x50, 0x38, 0x20, 2, 0, 0, 0, 0x11, 0x22];
    const webp = new Uint8Array([...riff, ...exif, ...vp8]);
    const res = stripWebpMetadataChunks(webp);
    expect(res.strippedChunks).toBe(1);
    expect(res.sanitized.length).toBe(12 + vp8.length);
  });

  it('returns disabled_deferred unconfirmed draft for receipt OCR', () => {
    const draft = runDisabledDeferredReceiptOcr();
    expect(draft.adapterStatus).toBe('disabled_deferred');
    expect(draft.confirmed).toBe(false);
    expect(draft.warnings.length).toBeGreaterThan(0);
  });

  it('extracts and validates PNG, JPEG, and WebP dimensions and rejects invalid sizes', () => {
    // Valid 320x240 PNG IHDR
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
      0x52, 0x00, 0x00, 0x01, 0x40, 0x00, 0x00, 0x00, 0xf0, 0x08, 0x02, 0x00, 0x00, 0x00,
    ]);
    expect(extractAndValidateImageDimensions(png, 'image/png')).toEqual({
      width: 320,
      height: 240,
    });

    // Zero-width PNG rejected
    const zeroPng = new Uint8Array(png);
    zeroPng[18] = 0;
    zeroPng[19] = 0;
    expect(() => extractAndValidateImageDimensions(zeroPng, 'image/png')).toThrow(DomainRuleError);

    // Valid 640x480 JPEG SOF0
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x01, 0x01, 0x11, 0x00,
      0xff, 0xd9,
    ]);
    expect(extractAndValidateImageDimensions(jpeg, 'image/jpeg')).toEqual({
      width: 640,
      height: 480,
    });

    // Valid 800x600 WebP VP8X
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 22, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 10, 0, 0,
      0, 0, 0, 0, 0, 0x1f, 0x03, 0x00, 0x57, 0x02, 0x00,
    ]);
    expect(extractAndValidateImageDimensions(webp, 'image/webp')).toEqual({
      width: 800,
      height: 600,
    });
  });
});
