import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRightLeft, Package, PlusCircle, ShoppingCart, Truck } from 'lucide-react';
import {
  Button,
  DataTable,
  InputField,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { apiRequest } from '../../lib/apiClient.js';
import { createMutationId, parseRupeesToPaise, todayIsoIst } from '../../lib/moneyInput.js';

const materialItemSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  unit: z.string(),
  currentStockMilli: z.number(),
  lowStockThresholdMilli: z.number(),
  isLowStock: z.boolean(),
  standardUnitCostPaise: z.number().optional(),
});

const poItemSchema = z.object({
  id: z.string(),
  description: z.string(),
  unit: z.string(),
  ordered_qty_milli: z.number(),
  delivered_qty_milli: z.number(),
  unit_rate_paise: z.number(),
});

const poRowSchema = z.object({
  id: z.string(),
  po_number: z.string(),
  supplier_name: z.string().nullable().optional(),
  status: z.string(),
  total_paise: z.number(),
  items: z.array(poItemSchema),
});

interface Phase6MaterialPulsePanelProps {
  projectId: string;
  otherProjects?: readonly { id: string; code: string; name: string }[];
  locale: 'kn' | 'en';
  csrfToken: string | null;
}

export function Phase6MaterialPulsePanel({
  projectId,
  otherProjects: providedOtherProjects,
  locale,
  csrfToken,
}: Phase6MaterialPulsePanelProps) {
  const { pushToast } = useToast();
  const [materials, setMaterials] = useState<z.infer<typeof materialItemSchema>[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<z.infer<typeof poRowSchema>[]>([]);
  const [fetchedOtherProjects, setFetchedOtherProjects] = useState<
    { id: string; code: string; name: string }[]
  >([]);
  const otherProjects = providedOtherProjects ?? fetchedOtherProjects;
  const [saving, setSaving] = useState(false);

  // Add material
  const [matName, setMatName] = useState('');
  const [matUnit, setMatUnit] = useState('bags');
  const [matOpening, setMatOpening] = useState('0');
  const [matCostRupees, setMatCostRupees] = useState('380');

  // Record movement
  const [movMatId, setMovMatId] = useState('');
  const [movType, setMovType] = useState<'receipt' | 'issue' | 'return' | 'wastage_adjustment'>(
    'issue',
  );
  const [movQty, setMovQty] = useState('10');

  // Create PO
  const [poSupplier, setPoSupplier] = useState('');
  const [poMatId, setPoMatId] = useState('');
  const [poQty, setPoQty] = useState('50');
  const [poRateRupees, setPoRateRupees] = useState('380');

  // Transfer stock
  const [trMatId, setTrMatId] = useState('');
  const [trTargetId, setTrTargetId] = useState(otherProjects[0]?.id ?? '');
  const [trQty, setTrQty] = useState('10');

  async function loadMaterials() {
    try {
      const [mRes, pRes, prjRes] = await Promise.all([
        apiRequest(
          `/api/v1/materials?projectId=${projectId}`,
          z.object({ materials: z.array(materialItemSchema) }),
        ),
        apiRequest(
          `/api/v1/purchase-orders?projectId=${projectId}`,
          z.object({ purchaseOrders: z.array(poRowSchema) }),
        ),
        providedOtherProjects
          ? Promise.resolve(null)
          : apiRequest(
              '/api/v1/projects',
              z.object({
                projects: z.array(z.object({ id: z.string(), code: z.string(), name: z.string() })),
              }),
            ),
      ]);
      setMaterials(mRes.data.materials);
      setPurchaseOrders(pRes.data.purchaseOrders);
      if (prjRes) {
        setFetchedOtherProjects(prjRes.data.projects.filter((p) => p.id !== projectId));
      }
      if (!movMatId && mRes.data.materials[0]) setMovMatId(mRes.data.materials[0].id);
      if (!poMatId && mRes.data.materials[0]) setPoMatId(mRes.data.materials[0].id);
      if (!trMatId && mRes.data.materials[0]) setTrMatId(mRes.data.materials[0].id);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to load site materials.',
          'ಸೈಟ್ ಸಾಮಗ್ರಿಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadMaterials());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const effectiveTrTargetId = trTargetId || otherProjects[0]?.id || '';

  async function handleAddMaterial(event: FormEvent) {
    event.preventDefault();
    const openingUnits = Number.parseFloat(matOpening || '0');
    const costPaise = parseRupeesToPaise(matCostRupees || '0');
    if (!Number.isFinite(openingUnits) || openingUnits < 0 || costPaise === null) {
      pushToast({
        title: 'Enter valid stock quantity and unit rate.',
        titleKn: 'ಮಾನ್ಯವಾದ ಪ್ರಮಾಣ ಮತ್ತು ದರವನ್ನು ನಮೂದಿಸಿ.',
        tone: 'critical',
      });
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/v1/materials', z.object({ id: z.string() }), {
        method: 'POST',
        csrfToken,
        body: {
          projectId,
          name: matName.trim(),
          unit: matUnit.trim(),
          openingStockMilli: Math.round(openingUnits * 1000),
          standardUnitCostPaise: costPaise,
          lowStockThresholdMilli: 10_000,
          clientMutationId: createMutationId(),
        },
      });
      setMatName('');
      pushToast({
        title: 'Material added to site stock',
        titleKn: 'ಸಾಮಗ್ರಿಯನ್ನು ಸೈಟ್ ದಾಸ್ತಾನಿಗೆ ಸೇರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadMaterials();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to add material.', 'ಸಾಮಗ್ರಿ ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRecordMovement(event: FormEvent) {
    event.preventDefault();
    const qtyUnits = Number.parseFloat(movQty);
    if (!movMatId || !Number.isFinite(qtyUnits) || qtyUnits <= 0) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/materials/movements', z.object({ newStockMilli: z.number() }), {
        method: 'POST',
        csrfToken,
        body: {
          projectId,
          materialId: movMatId,
          movementType: movType,
          quantityMilli: Math.round(qtyUnits * 1000),
          clientMutationId: createMutationId(),
        },
      });
      pushToast({
        title: 'Stock movement updated',
        titleKn: 'ದಾಸ್ತಾನು ಚಲನೆ ದಾಖಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadMaterials();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Stock movement blocked.', 'ದಾಸ್ತಾನು ಚಲನೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleCreatePo(event: FormEvent) {
    event.preventDefault();
    const mat = materials.find((m) => m.id === poMatId);
    const qtyUnits = Number.parseFloat(poQty);
    const ratePaise = parseRupeesToPaise(poRateRupees);
    if (!mat || !Number.isFinite(qtyUnits) || qtyUnits <= 0 || ratePaise === null) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/purchase-orders', z.object({ id: z.string() }), {
        method: 'POST',
        csrfToken,
        body: {
          projectId,
          supplierName: poSupplier.trim() || 'Site Material Supplier',
          items: [
            {
              materialId: mat.id,
              description: mat.name,
              unit: mat.unit,
              orderedQtyMilli: Math.round(qtyUnits * 1000),
              unitRatePaise: ratePaise,
              taxBps: 0,
            },
          ],
          clientMutationId: createMutationId(),
        },
      });
      setPoSupplier('');
      pushToast({
        title: 'Purchase Order issued',
        titleKn: 'ಖರೀದಿ ಆದೇಶ (PO) ನೀಡಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadMaterials();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to create Purchase Order.',
          'ಖರೀದಿ ಆದೇಶ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleVerifyRemainingDelivery(po: z.infer<typeof poRowSchema>) {
    const remainingItems = po.items
      .filter((it) => it.ordered_qty_milli > it.delivered_qty_milli)
      .map((it) => ({
        poItemId: it.id,
        acceptedQtyMilli: it.ordered_qty_milli - it.delivered_qty_milli,
      }));
    if (remainingItems.length === 0) return;
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/purchase-orders/${po.id}/deliveries`,
        z.object({ poStatus: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            deliveryDate: todayIsoIst(),
            items: remainingItems,
            notes: 'Verified full site receipt',
            clientMutationId: createMutationId(),
          },
        },
      );
      pushToast({
        title: 'Delivery verified & added to stock',
        titleKn: 'ಸಾಮಗ್ರಿ ಸ್ವೀಕೃತಿ ದೃಢೀಕರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadMaterials();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to verify delivery.', 'ವಿತರಣೆ ದೃಢೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleTransfer(event: FormEvent) {
    event.preventDefault();
    const qtyUnits = Number.parseFloat(trQty);
    if (!trMatId || !effectiveTrTargetId || !Number.isFinite(qtyUnits) || qtyUnits <= 0) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/material-transfers', z.object({ transferId: z.string() }), {
        method: 'POST',
        csrfToken,
        body: {
          fromProjectId: projectId,
          toProjectId: effectiveTrTargetId,
          fromMaterialId: trMatId,
          quantityMilli: Math.round(qtyUnits * 1000),
          notes: 'Inter-site material transfer',
          clientMutationId: createMutationId(),
        },
      });
      pushToast({
        title: 'Stock transferred between sites',
        titleKn: 'ಸಾಮಗ್ರಿಯನ್ನು ಬೇರೆ ಸೈಟ್‌ಗೆ ವರ್ಗಾಯಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadMaterials();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to transfer stock.', 'ದಾಸ್ತಾನು ವರ್ಗಾವಣೆ ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-5">
      <summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
        <span className="inline-flex items-center gap-2.5">
          <Package className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
          <span>
            {locale === 'kn'
              ? `ಸಾಮಗ್ರಿ ದಾಸ್ತಾನು ಮತ್ತು ಖರೀದಿ ಆದೇಶ (${materials.length})`
              : `Site Materials, POs & Stock (${materials.length})`}
          </span>
        </span>
        <span className="text-xs font-normal text-[var(--gh-accent)]">
          {locale === 'kn' ? 'ತೆರೆಯಿರಿ / ಮುಚ್ಚಿ' : 'Expand / Collapse'}
        </span>
      </summary>

      <div className="mt-5 space-y-6 border-t border-[var(--gh-hairline)] pt-5">
        <DataTable
          caption={locale === 'kn' ? 'ಸೈಟ್ ದಾಸ್ತಾನು' : 'Site Material Stock'}
          rows={materials}
          rowKey={(m) => m.id}
          emptyLabel={locale === 'kn' ? 'ಇನ್ನೂ ಸಾಮಗ್ರಿಗಳನ್ನು ಸೇರಿಸಿಲ್ಲ' : 'No site materials added yet'}
          columns={[
            {
              key: 'name',
              header: locale === 'kn' ? 'ಸಾಮಗ್ರಿ' : 'Material',
              render: (m) => (
                <div>
                  <p className="font-semibold text-[var(--gh-ink)]">{m.name}</p>
                  <p className="text-xs text-[var(--gh-ink-muted)]">{m.unit}</p>
                </div>
              ),
            },
            {
              key: 'stock',
              header: locale === 'kn' ? 'ಲಭ್ಯ ದಾಸ್ತಾನು' : 'In Stock',
              align: 'right',
              render: (m) => (
                <span className="font-mono text-sm text-[var(--gh-ink)]">
                  {(m.currentStockMilli / 1000).toLocaleString('en-IN')} {m.unit}
                </span>
              ),
            },
            {
              key: 'status',
              header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Alert',
              render: (m) => (
                <StatusIndicator
                  tone={m.isLowStock ? 'attention' : 'verified'}
                  label={
                    m.isLowStock
                      ? locale === 'kn'
                        ? 'ಕಡಿಮೆ ದಾಸ್ತಾನು'
                        : 'Low stock'
                      : locale === 'kn'
                        ? 'ಸಾಕಷ್ಟಿದೆ'
                        : 'Healthy'
                  }
                />
              ),
            },
          ]}
        />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SurfaceCard>
            <h3 className="font-editorial text-lg font-semibold text-[var(--gh-ink)]">
              {locale === 'kn' ? 'ಹೊಸ ಸಾಮಗ್ರಿ ಸೇರಿಸಿ' : 'Add Site Material'}
            </h3>
            <form onSubmit={(e) => void handleAddMaterial(e)} className="mt-3 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <InputField
                  label={locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಹೆಸರು' : 'Material Name'}
                  placeholder="OPC 53 Cement"
                  value={matName}
                  onChange={(e) => setMatName(e.target.value)}
                  required
                />
                <InputField
                  label={locale === 'kn' ? 'ಘಟಕ' : 'Unit'}
                  value={matUnit}
                  onChange={(e) => setMatUnit(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <InputField
                  label={locale === 'kn' ? 'ಆರಂಭಿಕ ದಾಸ್ತಾನು' : 'Opening Stock'}
                  inputMode="decimal"
                  value={matOpening}
                  onChange={(e) => setMatOpening(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ಘಟಕ ದರ (₹)' : 'Unit Rate (₹)'}
                  inputMode="decimal"
                  value={matCostRupees}
                  onChange={(e) => setMatCostRupees(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                loading={saving}
                leftIcon={<PlusCircle className="h-4 w-4" aria-hidden="true" />}
              >
                {locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಉಳಿಸಿ' : 'Add Material'}
              </Button>
            </form>
          </SurfaceCard>

          <SurfaceCard>
            <h3 className="font-editorial text-lg font-semibold text-[var(--gh-ink)]">
              {locale === 'kn' ? 'ದಾಸ್ತಾನು ಬಳಕೆ / ಸ್ವೀಕೃತಿ' : 'Issue or Receive Stock'}
            </h3>
            <form onSubmit={(e) => void handleRecordMovement(e)} className="mt-3 space-y-3">
              <SelectField
                label={locale === 'kn' ? 'ಸಾಮಗ್ರಿ' : 'Material'}
                value={movMatId}
                onChange={(e) => setMovMatId(e.target.value)}
                options={materials.map((m) => ({ value: m.id, label: `${m.name} (${m.unit})` }))}
              />
              <div className="grid grid-cols-2 gap-3">
                <SelectField
                  label={locale === 'kn' ? 'ಚಲನೆ' : 'Movement'}
                  value={movType}
                  onChange={(e) =>
                    setMovType(
                      e.target.value as 'receipt' | 'issue' | 'return' | 'wastage_adjustment',
                    )
                  }
                  options={[
                    { value: 'issue', label: locale === 'kn' ? 'ಸೈಟ್‌ಗೆ ನೀಡಿಕೆ' : 'Issue to work' },
                    { value: 'receipt', label: locale === 'kn' ? 'ಸ್ವೀಕೃತಿ' : 'Direct receipt' },
                    { value: 'return', label: locale === 'kn' ? 'ವಾಪಸ್' : 'Return to store' },
                    {
                      value: 'wastage_adjustment',
                      label: locale === 'kn' ? 'ವ್ಯರ್ಥ ಹೊಂದಾಣಿಕೆ' : 'Wastage',
                    },
                  ]}
                />
                <InputField
                  label={locale === 'kn' ? 'ಪ್ರಮಾಣ' : 'Quantity'}
                  inputMode="decimal"
                  value={movQty}
                  onChange={(e) => setMovQty(e.target.value)}
                  required
                />
              </div>
              <Button type="submit" variant="secondary" loading={saving}>
                {locale === 'kn' ? 'ದಾಸ್ತಾನು ನವೀಕರಿಸಿ' : 'Update Stock'}
              </Button>
            </form>
          </SurfaceCard>
        </div>

        {/* Purchase Orders & Inter-Site Transfer */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SurfaceCard>
            <h3 className="font-editorial text-lg font-semibold text-[var(--gh-ink)]">
              {locale === 'kn' ? 'ಹೊಸ ಖರೀದಿ ಆದೇಶ (PO)' : 'Issue Purchase Order'}
            </h3>
            <form onSubmit={(e) => void handleCreatePo(e)} className="mt-3 space-y-3">
              <InputField
                label={locale === 'kn' ? 'ಪೂರೈಕೆದಾರರ ಹೆಸರು' : 'Supplier Name'}
                placeholder="Cauvery Traders"
                value={poSupplier}
                onChange={(e) => setPoSupplier(e.target.value)}
              />
              <div className="grid grid-cols-3 gap-2">
                <SelectField
                  label={locale === 'kn' ? 'ಸಾಮಗ್ರಿ' : 'Material'}
                  value={poMatId}
                  onChange={(e) => setPoMatId(e.target.value)}
                  options={materials.map((m) => ({ value: m.id, label: m.name }))}
                />
                <InputField
                  label={locale === 'kn' ? 'ಪ್ರಮಾಣ' : 'Qty'}
                  inputMode="decimal"
                  value={poQty}
                  onChange={(e) => setPoQty(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ದರ (₹)' : 'Rate (₹)'}
                  inputMode="decimal"
                  value={poRateRupees}
                  onChange={(e) => setPoRateRupees(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                loading={saving}
                leftIcon={<ShoppingCart className="h-4 w-4" aria-hidden="true" />}
              >
                {locale === 'kn' ? 'ಖರೀದಿ ಆದೇಶ ಕಳುಹಿಸಿ' : 'Issue PO'}
              </Button>
            </form>
          </SurfaceCard>

          {otherProjects.length > 0 ? (
            <SurfaceCard>
              <h3 className="font-editorial text-lg font-semibold text-[var(--gh-ink)]">
                {locale === 'kn' ? 'ಬೇರೆ ಸೈಟ್‌ಗೆ ಸಾಮಗ್ರಿ ವರ್ಗಾವಣೆ' : 'Transfer Stock to Another Site'}
              </h3>
              <form onSubmit={(e) => void handleTransfer(e)} className="mt-3 space-y-3">
                <SelectField
                  label={locale === 'kn' ? 'ಸಾಮಗ್ರಿ' : 'Material'}
                  value={trMatId}
                  onChange={(e) => setTrMatId(e.target.value)}
                  options={materials.map((m) => ({ value: m.id, label: m.name }))}
                />
                <div className="grid grid-cols-2 gap-3">
                  <SelectField
                    label={locale === 'kn' ? 'ಗಮ್ಯ ಸೈಟ್' : 'Destination Site'}
                    value={effectiveTrTargetId}
                    onChange={(e) => setTrTargetId(e.target.value)}
                    options={otherProjects.map((p) => ({
                      value: p.id,
                      label: `${p.code} · ${p.name}`,
                    }))}
                  />
                  <InputField
                    label={locale === 'kn' ? 'ಪ್ರಮಾಣ' : 'Quantity'}
                    inputMode="decimal"
                    value={trQty}
                    onChange={(e) => setTrQty(e.target.value)}
                  />
                </div>
                <Button
                  type="submit"
                  variant="secondary"
                  loading={saving}
                  leftIcon={<ArrowRightLeft className="h-4 w-4" aria-hidden="true" />}
                >
                  {locale === 'kn' ? 'ಸಾಮಗ್ರಿ ವರ್ಗಾಯಿಸಿ' : 'Transfer Stock'}
                </Button>
              </form>
            </SurfaceCard>
          ) : null}
        </div>

        {purchaseOrders.length > 0 ? (
          <DataTable
            caption={locale === 'kn' ? 'ಖರೀದಿ ಆದೇಶಗಳು' : 'Site Purchase Orders'}
            rows={purchaseOrders}
            rowKey={(po) => po.id}
            emptyLabel={locale === 'kn' ? 'ಯಾವುದೇ ಆದೇಶಗಳಿಲ್ಲ' : 'No purchase orders'}
            columns={[
              {
                key: 'po',
                header: locale === 'kn' ? 'PO ಸಂಖ್ಯೆ' : 'PO Number',
                render: (po) => (
                  <div>
                    <p className="font-mono text-xs text-[var(--gh-accent)]">{po.po_number}</p>
                    <p className="text-xs text-[var(--gh-ink-muted)]">{po.supplier_name ?? 'Supplier'}</p>
                  </div>
                ),
              },
              {
                key: 'status',
                header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                render: (po) => {
                  const st = humanizeStatus(po.status, locale);
                  return <StatusIndicator tone={st.tone} label={st.label} />;
                },
              },
              {
                key: 'action',
                header: locale === 'kn' ? 'ದೃಢೀಕರಣ' : 'Verify Receipt',
                render: (po) =>
                  po.status !== 'delivered' && po.status !== 'cancelled' ? (
                    <Button
                      size="md"
                      variant="secondary"
                      leftIcon={<Truck className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={() => void handleVerifyRemainingDelivery(po)}
                    >
                      {locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಸ್ವೀಕರಿಸಿ' : 'Verify Delivery'}
                    </Button>
                  ) : null,
              },
            ]}
          />
        ) : null}
      </div>
    </details>
  );
}
