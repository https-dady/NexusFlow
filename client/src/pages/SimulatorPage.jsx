import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import {
  Activity,
  Copy,
  DatabaseZap,
  Gauge,
  History,
  Pause,
  Play,
  Plus,
  Radio,
  Settings2,
  SlidersHorizontal,
  Square,
  Trash2,
  TriangleAlert,
  WifiOff,
  Zap,
} from 'lucide-react';
import { Card, CardHeader, StatCard } from '../components/ui/Card.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Badge, StatusBadge } from '../components/ui/Badge.jsx';
import { Input, Select, Textarea } from '../components/ui/Form.jsx';
import { EmptyState, InlineNotice, Skeleton, TableSkeleton } from '../components/ui/Feedback.jsx';
import { PageHeader } from '../components/ui/DataDisplay.jsx';
import { Modal } from '../components/ui/Modal.jsx';
import {
  useArchiveScenarioMutation,
  useCreateScenarioMutation,
  useDuplicateScenarioMutation,
  useGetDeviceOptionsQuery,
  useGetScenariosQuery,
  useGetSimulationRunsQuery,
  useGetSimulationSummaryQuery,
  usePauseSimulationMutation,
  useResumeSimulationMutation,
  useRunBackfillMutation,
  useStartSimulationMutation,
  useStopSimulationMutation,
  useUpdateScenarioMutation,
  useUpdateSimulationControlsMutation,
} from '../store/api/nexusApi.js';
import { pushToast } from '../store/uiSlice.js';
import { errorMessage, formatNumber, localeDateInput, relativeTime } from '../lib/utils.js';

const initialScenario = {
  name: '',
  description: '',
  intervalSec: 5,
  seed: '',
  behavior: {
    anomalyChance: 1,
    sensorFailureChance: 0.2,
    offlineChance: 0.2,
    temperatureBias: 0,
    humidityBias: 0,
  },
};

function ScenarioModal({ open, onClose, scenario, onSaved }) {
  const dispatch = useDispatch();
  const [createScenario, { isLoading: creating }] = useCreateScenarioMutation();
  const [updateScenario, { isLoading: updating }] = useUpdateScenarioMutation();
  const [form, setForm] = useState(initialScenario);
  const [error, setError] = useState('');
  const isEdit = Boolean(scenario?.id);
  const saving = creating || updating;

  useEffect(() => {
    if (!open) return;
    setError('');
    if (scenario) {
      setForm({
        name: scenario.name ?? '',
        description: scenario.description ?? '',
        intervalSec: scenario.intervalSec ?? 5,
        seed: scenario.seed ?? '',
        behavior: {
          anomalyChance: Number(((scenario.behavior?.anomalyChance ?? 0) * 100).toFixed(2)),
          sensorFailureChance: Number(
            ((scenario.behavior?.sensorFailureChance ?? 0) * 100).toFixed(2)
          ),
          offlineChance: Number(((scenario.behavior?.offlineChance ?? 0) * 100).toFixed(2)),
          temperatureBias: scenario.behavior?.temperatureBias ?? 0,
          humidityBias: scenario.behavior?.humidityBias ?? 0,
        },
      });
    } else {
      setForm(initialScenario);
    }
  }, [open, scenario]);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (form.name.trim().length < 2) {
      setError('Give the scenario a name.');
      return;
    }
    const payload = {
      name: form.name.trim(),
      description: form.description,
      intervalSec: Number(form.intervalSec),
      seed: form.seed || undefined,
      behavior: {
        anomalyChance: Number(form.behavior.anomalyChance) / 100,
        sensorFailureChance: Number(form.behavior.sensorFailureChance) / 100,
        offlineChance: Number(form.behavior.offlineChance) / 100,
        temperatureBias: Number(form.behavior.temperatureBias),
        humidityBias: Number(form.behavior.humidityBias),
      },
    };
    try {
      if (isEdit) await updateScenario({ id: scenario.id, ...payload }).unwrap();
      else await createScenario(payload).unwrap();
      dispatch(
        pushToast({
          title: isEdit ? 'Scenario updated' : 'Scenario created',
          message: payload.name,
        })
      );
      onSaved?.();
      onClose();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to save this scenario.'));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit scenario' : 'New simulation scenario'}
      description="Scenarios shape generated telemetry — interval, randomness and bias."
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            {isEdit ? 'Save scenario' : 'Create scenario'}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <InlineNotice tone="danger" title="Check the scenario">
            {error}
          </InlineNotice>
        )}
        <Input
          label="Scenario name"
          required
          value={form.name}
          onChange={(event) => setForm((previous) => ({ ...previous, name: event.target.value }))}
          placeholder="Cold-chain stress test"
        />
        <Textarea
          label="Description"
          rows={2}
          value={form.description}
          onChange={(event) =>
            setForm((previous) => ({ ...previous, description: event.target.value }))
          }
          placeholder="How this scenario behaves and what it is used for."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Interval (seconds)"
            type="number"
            min={2}
            max={3600}
            value={form.intervalSec}
            onChange={(event) =>
              setForm((previous) => ({ ...previous, intervalSec: event.target.value }))
            }
            hint="How often a new telemetry point is generated."
          />
          <Input
            label="Seed"
            value={form.seed}
            onChange={(event) => setForm((previous) => ({ ...previous, seed: event.target.value }))}
            placeholder="Optional deterministic seed"
          />
        </div>

        <div>
          <p className="label">Behaviour probabilities (%)</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Anomaly"
              type="number"
              min={0}
              max={100}
              step="0.1"
              value={form.behavior.anomalyChance}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  behavior: { ...previous.behavior, anomalyChance: event.target.value },
                }))
              }
            />
            <Input
              label="Sensor failure"
              type="number"
              min={0}
              max={100}
              step="0.1"
              value={form.behavior.sensorFailureChance}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  behavior: { ...previous.behavior, sensorFailureChance: event.target.value },
                }))
              }
            />
            <Input
              label="Offline blip"
              type="number"
              min={0}
              max={100}
              step="0.1"
              value={form.behavior.offlineChance}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  behavior: { ...previous.behavior, offlineChance: event.target.value },
                }))
              }
            />
          </div>
        </div>

        <div>
          <p className="label">Metric bias</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Temperature bias"
              type="number"
              step="0.1"
              value={form.behavior.temperatureBias}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  behavior: { ...previous.behavior, temperatureBias: event.target.value },
                }))
              }
              hint="Shift in °C applied to generated temperature."
            />
            <Input
              label="Humidity bias"
              type="number"
              step="0.1"
              value={form.behavior.humidityBias}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  behavior: { ...previous.behavior, humidityBias: event.target.value },
                }))
              }
              hint="Shift in % applied to generated humidity."
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}

function RunControlsModal({ open, onClose, run, device }) {
  const dispatch = useDispatch();
  const [updateControls, { isLoading }] = useUpdateSimulationControlsMutation();
  const sensors = useMemo(() => device?.sensors ?? [], [device]);
  const [anomalyMetric, setAnomalyMetric] = useState(sensors[0]?.key ?? '');
  const [anomalyValue, setAnomalyValue] = useState('42');
  const [anomalyDuration, setAnomalyDuration] = useState(60);
  const [failureMetric, setFailureMetric] = useState(sensors[0]?.key ?? '');
  const [failureDuration, setFailureDuration] = useState(60);
  const [offlineDuration, setOfflineDuration] = useState(60);

  useEffect(() => {
    if (!sensors.length) return;
    setAnomalyMetric(sensors[0].key);
    setFailureMetric(sensors[0].key);
  }, [sensors]);

  const send = async (body, message) => {
    try {
      await updateControls({ id: run.id, ...body }).unwrap();
      dispatch(pushToast({ title: 'Controls applied', message }));
    } catch (requestError) {
      dispatch(
        pushToast({ title: 'Control failed', message: errorMessage(requestError), tone: 'danger' })
      );
    }
  };

  if (!run) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Inject into ${run.deviceName ?? run.deviceId}`}
      description="Temporary, time-boxed controls. They expire automatically and never touch actuators."
      size="lg"
      footer={
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="flame">Interval {run.intervalSec}s</Badge>
          <Badge tone="neutral">{formatNumber(run.generatedCount ?? 0)} points generated</Badge>
          {run.runtime?.offline && <Badge tone="danger">Offline control active</Badge>}
        </div>

        <div className="rounded-2xl border border-line/70 p-4">
          <div className="flex items-center gap-2">
            <TriangleAlert className="h-4 w-4 text-gold" />
            <p className="text-[12.5px] font-bold text-ink">Force an anomaly</p>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">
            Overrides one metric with a fixed value for a short window.
          </p>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-4">
            <Select
              label="Metric"
              value={anomalyMetric}
              onChange={(event) => setAnomalyMetric(event.target.value)}
            >
              {sensors.map((sensor) => (
                <option key={sensor.key} value={sensor.key}>
                  {sensor.label}
                </option>
              ))}
            </Select>
            <Input
              label="Value"
              type="number"
              step="any"
              value={anomalyValue}
              onChange={(event) => setAnomalyValue(event.target.value)}
            />
            <Input
              label="Seconds"
              type="number"
              min={5}
              max={3600}
              value={anomalyDuration}
              onChange={(event) => setAnomalyDuration(event.target.value)}
            />
            <div className="flex items-end">
              <Button
                className="w-full"
                icon={Zap}
                loading={isLoading}
                disabled={!anomalyMetric}
                onClick={() =>
                  send(
                    {
                      anomaly: {
                        key: anomalyMetric,
                        value: Number(anomalyValue),
                        durationSec: Number(anomalyDuration),
                      },
                    },
                    `${anomalyMetric} pinned to ${anomalyValue} for ${anomalyDuration}s`
                  )
                }
              >
                Inject
              </Button>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-line/70 p-4">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-danger" />
            <p className="text-[12.5px] font-bold text-ink">Simulate a sensor failure</p>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">
            The sensor disappears from payloads for the window.
          </p>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
            <Select
              label="Sensor"
              value={failureMetric}
              onChange={(event) => setFailureMetric(event.target.value)}
            >
              {sensors.map((sensor) => (
                <option key={sensor.key} value={sensor.key}>
                  {sensor.label}
                </option>
              ))}
            </Select>
            <Input
              label="Seconds"
              type="number"
              min={5}
              max={3600}
              value={failureDuration}
              onChange={(event) => setFailureDuration(event.target.value)}
            />
            <div className="flex items-end">
              <Button
                variant="danger-soft"
                className="w-full"
                icon={Activity}
                loading={isLoading}
                disabled={!failureMetric}
                onClick={() =>
                  send(
                    {
                      sensorFailure: {
                        key: failureMetric,
                        durationSec: Number(failureDuration),
                        reason: 'Injected from simulator console',
                      },
                    },
                    `${failureMetric} failing for ${failureDuration}s`
                  )
                }
              >
                Break sensor
              </Button>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-line/70 p-4">
          <div className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 text-info" />
            <p className="text-[12.5px] font-bold text-ink">Take the device offline</p>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">
            No telemetry is emitted until the control expires.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2.5">
            <Input
              label="Seconds"
              type="number"
              min={5}
              max={3600}
              value={offlineDuration}
              onChange={(event) => setOfflineDuration(event.target.value)}
              containerClassName="w-32"
            />
            <Button
              variant="outline"
              icon={WifiOff}
              loading={isLoading}
              onClick={() =>
                send(
                  { offline: true, durationSec: Number(offlineDuration) },
                  `Offline for ${offlineDuration}s`
                )
              }
            >
              Go offline
            </Button>
            <Button
              variant="ghost"
              icon={Radio}
              loading={isLoading}
              onClick={() => send({ offline: false }, 'Back online')}
            >
              Clear offline
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cloud p-3.5">
          <p className="text-[11.5px] text-muted">
            Clear injected failures and anomalies without stopping the run.
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              loading={isLoading}
              onClick={() => send({ clearSensorFailures: true }, 'Sensor failures cleared')}
            >
              Clear failures
            </Button>
            <Button
              size="sm"
              variant="outline"
              loading={isLoading}
              onClick={() => send({ clearAnomalies: true }, 'Anomalies cleared')}
            >
              Clear anomalies
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default function SimulatorPage() {
  const dispatch = useDispatch();
  const [searchParams] = useSearchParams();
  const preselect = searchParams.get('device') ?? '';
  const [scenarioModal, setScenarioModal] = useState(null);
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [controlsRun, setControlsRun] = useState(null);
  const [startForm, setStartForm] = useState({
    deviceId: preselect,
    scenarioId: '',
    intervalSec: '',
    seed: '',
  });
  const [backfillForm, setBackfillForm] = useState({
    deviceId: preselect,
    scenarioId: '',
    intervalSec: 60,
    from: localeDateInput(new Date(Date.now() - 24 * 3600 * 1000)),
    to: localeDateInput(new Date()),
  });
  const [backfillResult, setBackfillResult] = useState(null);
  const [startError, setStartError] = useState('');

  const summaryQuery = useGetSimulationSummaryQuery(undefined, { pollingInterval: 8_000 });
  const scenariosQuery = useGetScenariosQuery({ limit: 50 });
  const runsQuery = useGetSimulationRunsQuery({ limit: 30 }, { pollingInterval: 8_000 });
  const devicesQuery = useGetDeviceOptionsQuery();

  const [startSimulation, { isLoading: starting }] = useStartSimulationMutation();
  const [pauseSimulation] = usePauseSimulationMutation();
  const [resumeSimulation] = useResumeSimulationMutation();
  const [stopSimulation] = useStopSimulationMutation();
  const [runBackfill, { isLoading: backfilling }] = useRunBackfillMutation();
  const [duplicateScenario] = useDuplicateScenarioMutation();
  const [archiveScenario, { isLoading: archiving }] = useArchiveScenarioMutation();

  const simulatedDevices = useMemo(
    () => (devicesQuery.data?.data ?? []).filter((device) => device.source === 'simulated'),
    [devicesQuery.data]
  );
  const scenarios = useMemo(() => scenariosQuery.data?.data ?? [], [scenariosQuery.data]);
  const runs = runsQuery.data?.data ?? [];
  const activeRuns = runs.filter((run) => run.active);
  const summary = summaryQuery.data ?? {};
  const deviceMap = useMemo(
    () => new Map(simulatedDevices.map((device) => [device.deviceId, device])),
    [simulatedDevices]
  );

  useEffect(() => {
    if (!simulatedDevices.length) return;
    setStartForm((previous) => ({
      ...previous,
      deviceId: previous.deviceId || simulatedDevices[0].deviceId,
    }));
    setBackfillForm((previous) => ({
      ...previous,
      deviceId: previous.deviceId || simulatedDevices[0].deviceId,
    }));
  }, [simulatedDevices]);

  useEffect(() => {
    if (!scenarios.length) return;
    setStartForm((previous) => ({
      ...previous,
      scenarioId: previous.scenarioId || scenarios[0].id,
    }));
    setBackfillForm((previous) => ({
      ...previous,
      scenarioId: previous.scenarioId || scenarios[0].id,
    }));
  }, [scenarios]);

  const onStart = async () => {
    setStartError('');
    if (!startForm.deviceId) {
      setStartError('Choose a simulated device first.');
      return;
    }
    try {
      await startSimulation({
        deviceId: startForm.deviceId,
        scenarioId: startForm.scenarioId || undefined,
        intervalSec: startForm.intervalSec ? Number(startForm.intervalSec) : undefined,
        seed: startForm.seed || undefined,
      }).unwrap();
      dispatch(pushToast({ title: 'Simulation started', message: startForm.deviceId }));
    } catch (requestError) {
      const message = errorMessage(requestError, 'Unable to start the simulation.');
      setStartError(message);
      dispatch(pushToast({ title: 'Simulation failed', message, tone: 'danger' }));
    }
  };

  const onRunAction = async (action, run) => {
    try {
      if (action === 'pause') await pauseSimulation(run.id).unwrap();
      if (action === 'resume') await resumeSimulation(run.id).unwrap();
      if (action === 'stop') await stopSimulation(run.id).unwrap();
      dispatch(pushToast({ title: `Simulation ${action === 'stop' ? 'stopped' : `${action}d`}` }));
    } catch (requestError) {
      dispatch(
        pushToast({ title: 'Action failed', message: errorMessage(requestError), tone: 'danger' })
      );
    }
  };

  const onBackfill = async () => {
    setBackfillResult(null);
    try {
      const result = await runBackfill({
        deviceId: backfillForm.deviceId,
        scenarioId: backfillForm.scenarioId || undefined,
        intervalSec: Number(backfillForm.intervalSec),
        from: new Date(backfillForm.from).toISOString(),
        to: new Date(backfillForm.to).toISOString(),
      }).unwrap();
      setBackfillResult(result);
      dispatch(
        pushToast({ title: 'Backfill complete', message: `${result.inserted} points inserted.` })
      );
    } catch (requestError) {
      dispatch(
        pushToast({ title: 'Backfill failed', message: errorMessage(requestError), tone: 'danger' })
      );
    }
  };

  const onDuplicate = async (scenario) => {
    try {
      await duplicateScenario(scenario.id).unwrap();
      dispatch(pushToast({ title: 'Scenario duplicated', message: 'The copy is editable.' }));
    } catch (requestError) {
      dispatch(
        pushToast({
          title: 'Duplicate failed',
          message: errorMessage(requestError),
          tone: 'danger',
        })
      );
    }
  };

  const onArchiveScenario = async () => {
    if (!archiveTarget) return;
    try {
      await archiveScenario(archiveTarget.id).unwrap();
      dispatch(pushToast({ title: 'Scenario archived', message: archiveTarget.name }));
      setArchiveTarget(null);
    } catch (requestError) {
      dispatch(
        pushToast({ title: 'Archive failed', message: errorMessage(requestError), tone: 'danger' })
      );
    }
  };

  const controlsDevice = controlsRun ? deviceMap.get(controlsRun.deviceId) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Simulation lab"
        title="Simulator"
        description="Generate realistic telemetry without hardware. Start live streams, backfill history and inject controlled incidents."
        actions={
          <Button
            icon={Plus}
            onClick={() => {
              setScenarioModal(null);
              setScenarioOpen(true);
            }}
          >
            New scenario
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Active runs"
          value={summary.active ?? 0}
          icon={Gauge}
          accent="#FD8549"
          hint={`${summary.states?.running ?? 0} running · ${summary.states?.paused ?? 0} paused`}
        />
        <StatCard
          label="Generated this session"
          value={formatNumber(summary.generatedThisSession ?? 0)}
          suffix="points"
          icon={DatabaseZap}
          accent="#FFC123"
          hint="Live runs counted in memory"
        />
        <StatCard
          label="Minimum interval"
          value={summary.minIntervalSec ?? '—'}
          suffix="sec"
          icon={SlidersHorizontal}
          accent="#4F6B8C"
          hint="Enforced by the server"
        />
        <StatCard
          label="Max backfill"
          value={formatNumber(summary.maxBackfillPoints ?? 0)}
          suffix="points"
          icon={History}
          accent="#1F8A5B"
          hint="Per backfill request"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            eyebrow="Launch"
            title="Start a live stream"
            description="Pick a simulated device and a scenario. Runs tick on the server and stream over sockets."
          />
          <div className="px-5 pb-5">
            {startError && (
              <InlineNotice tone="danger" title="Cannot start" className="mb-3">
                {startError}
              </InlineNotice>
            )}
            {simulatedDevices.length === 0 ? (
              <EmptyState
                icon={Gauge}
                title="No simulated devices"
                description="Provision a device with the simulator source to start generating telemetry."
                className="py-10"
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  label="Device"
                  value={startForm.deviceId}
                  onChange={(event) =>
                    setStartForm((previous) => ({ ...previous, deviceId: event.target.value }))
                  }
                >
                  {simulatedDevices.map((device) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.name} · {device.deviceId}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Scenario"
                  value={startForm.scenarioId}
                  onChange={(event) =>
                    setStartForm((previous) => ({ ...previous, scenarioId: event.target.value }))
                  }
                >
                  {scenarios.map((scenario) => (
                    <option key={scenario.id} value={scenario.id}>
                      {scenario.name}
                      {scenario.isTemplate ? ' (template)' : ''}
                    </option>
                  ))}
                </Select>
                <Input
                  label="Interval override (seconds)"
                  type="number"
                  min={2}
                  max={3600}
                  value={startForm.intervalSec}
                  onChange={(event) =>
                    setStartForm((previous) => ({ ...previous, intervalSec: event.target.value }))
                  }
                  placeholder="Use scenario default"
                />
                <Input
                  label="Seed"
                  value={startForm.seed}
                  onChange={(event) =>
                    setStartForm((previous) => ({ ...previous, seed: event.target.value }))
                  }
                  placeholder="Optional deterministic seed"
                />
                <div className="sm:col-span-2">
                  <Button
                    icon={Play}
                    loading={starting}
                    onClick={onStart}
                    className="w-full sm:w-auto"
                  >
                    Start simulation
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            eyebrow="Historical"
            title="Backfill data"
            description="Generate past telemetry for charts and analytics."
          />
          <div className="space-y-3 px-5 pb-5">
            <Select
              label="Device"
              value={backfillForm.deviceId}
              onChange={(event) =>
                setBackfillForm((previous) => ({ ...previous, deviceId: event.target.value }))
              }
            >
              {simulatedDevices.map((device) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.name}
                </option>
              ))}
            </Select>
            <Select
              label="Scenario"
              value={backfillForm.scenarioId}
              onChange={(event) =>
                setBackfillForm((previous) => ({ ...previous, scenarioId: event.target.value }))
              }
            >
              {scenarios.map((scenario) => (
                <option key={scenario.id} value={scenario.id}>
                  {scenario.name}
                </option>
              ))}
            </Select>
            <div className="grid grid-cols-2 gap-2.5">
              <Input
                label="Interval (s)"
                type="number"
                min={2}
                value={backfillForm.intervalSec}
                onChange={(event) =>
                  setBackfillForm((previous) => ({ ...previous, intervalSec: event.target.value }))
                }
              />
              <div />
              <Input
                label="From"
                type="datetime-local"
                value={backfillForm.from}
                onChange={(event) =>
                  setBackfillForm((previous) => ({ ...previous, from: event.target.value }))
                }
              />
              <Input
                label="To"
                type="datetime-local"
                value={backfillForm.to}
                onChange={(event) =>
                  setBackfillForm((previous) => ({ ...previous, to: event.target.value }))
                }
              />
            </div>
            <Button
              variant="outline"
              className="w-full"
              icon={DatabaseZap}
              loading={backfilling}
              onClick={onBackfill}
            >
              Run backfill
            </Button>
            {backfillResult && (
              <div className="rounded-xl border border-success/20 bg-success/5 px-3.5 py-3 text-[11.5px] text-[#15724a]">
                Inserted <strong>{backfillResult.inserted}</strong> points, skipped{' '}
                {backfillResult.skipped} of {backfillResult.total}. Device {backfillResult.deviceId}
                .
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          eyebrow="Running"
          title="Active simulations"
          description={`${activeRuns.length} live run${activeRuns.length === 1 ? '' : 's'}. Pause, resume, stop or inject incidents.`}
          action={
            <Button variant="ghost" size="sm" onClick={runsQuery.refetch}>
              Refresh
            </Button>
          }
        />
        {runsQuery.isLoading ? (
          <div className="grid gap-3 p-4 md:grid-cols-2">
            {Array.from({ length: 2 }).map((_, index) => (
              <Skeleton key={index} className="h-44" />
            ))}
          </div>
        ) : activeRuns.length === 0 ? (
          <EmptyState
            icon={Play}
            title="No active simulations"
            description="Start one above to bring the dashboard to life."
          />
        ) : (
          <div className="grid gap-3 p-4 md:grid-cols-2">
            {activeRuns.map((run) => {
              const device = deviceMap.get(run.deviceId);
              return (
                <div key={run.id} className="rounded-2xl border border-line/70 bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-bold text-ink">
                        {run.deviceName ?? run.deviceId}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-muted">
                        {run.scenarioName} · every {run.intervalSec}s
                      </p>
                    </div>
                    <StatusBadge status={run.state} />
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <div className="rounded-lg bg-cream/70 px-2.5 py-2">
                      <p className="text-[9px] font-bold tracking-wide text-muted uppercase">
                        Generated
                      </p>
                      <p className="mt-0.5 text-[13px] font-extrabold text-ink">
                        {formatNumber(run.generatedCount ?? 0)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-cream/70 px-2.5 py-2">
                      <p className="text-[9px] font-bold tracking-wide text-muted uppercase">
                        Started
                      </p>
                      <p className="mt-0.5 text-[11px] font-semibold text-ink">
                        {relativeTime(run.startedAt)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-cream/70 px-2.5 py-2">
                      <p className="text-[9px] font-bold tracking-wide text-muted uppercase">
                        Controls
                      </p>
                      <p className="mt-0.5 text-[11px] font-semibold text-ink">
                        {(run.controls?.anomalies?.length ?? 0) +
                          (run.controls?.sensorFailures?.length ?? 0)}
                      </p>
                    </div>
                  </div>

                  {run.runtime?.lastValueAt && (
                    <p className="mt-2 text-[10px] text-muted">
                      Last tick {relativeTime(run.runtime.lastValueAt)}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    {run.state === 'running' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        icon={Pause}
                        onClick={() => onRunAction('pause', run)}
                      >
                        Pause
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        icon={Play}
                        onClick={() => onRunAction('resume', run)}
                      >
                        Resume
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Settings2}
                      onClick={() => setControlsRun(run)}
                    >
                      Inject
                    </Button>
                    <Button
                      size="sm"
                      variant="danger-soft"
                      icon={Square}
                      onClick={() => onRunAction('stop', run)}
                    >
                      Stop
                    </Button>
                    {device && (
                      <span className="ml-auto text-[9.5px] text-muted">
                        {device.sensors.length} sensors
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            eyebrow="Library"
            title="Scenarios"
            description="Templates are read-only; duplicate one to customise its behaviour."
            action={<Badge tone="neutral">{scenarios.length} available</Badge>}
          />
          {scenariosQuery.isLoading ? (
            <TableSkeleton rows={4} columns={3} />
          ) : (
            <div className="divide-y divide-line/50">
              {scenarios.map((scenario) => (
                <div
                  key={scenario.id}
                  className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[12.5px] font-bold text-ink">{scenario.name}</p>
                      {scenario.isTemplate && <Badge tone="gold">Template</Badge>}
                      {scenario.activeRuns > 0 && (
                        <Badge tone="success">{scenario.activeRuns} active</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 max-w-xl text-[11px] leading-relaxed text-muted">
                      {scenario.description}
                    </p>
                    <p className="mt-1 text-[9.5px] text-muted">
                      Every {scenario.intervalSec}s · anomaly{' '}
                      {(scenario.behavior?.anomalyChance * 100 || 0).toFixed(1)}% · failure{' '}
                      {(scenario.behavior?.sensorFailureChance * 100 || 0).toFixed(1)}%
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    {!scenario.isTemplate && (
                      <button
                        type="button"
                        onClick={() => {
                          setScenarioModal(scenario);
                          setScenarioOpen(true);
                        }}
                        className="cursor-pointer rounded-lg p-1.5 text-muted transition hover:bg-cloud hover:text-ink"
                        aria-label={`Edit ${scenario.name}`}
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDuplicate(scenario)}
                      className="cursor-pointer rounded-lg p-1.5 text-muted transition hover:bg-cloud hover:text-ink"
                      aria-label={`Duplicate ${scenario.name}`}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    {!scenario.isTemplate && (
                      <button
                        type="button"
                        onClick={() => setArchiveTarget(scenario)}
                        className="cursor-pointer rounded-lg p-1.5 text-muted transition hover:bg-danger/10 hover:text-danger"
                        aria-label={`Archive ${scenario.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            eyebrow="Recent"
            title="Run history"
            description="Latest simulation runs across devices."
          />
          <div className="divide-y divide-line/50">
            {runs.slice(0, 8).map((run) => (
              <div key={run.id} className="flex items-center justify-between gap-2 px-5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-semibold text-ink">
                    {run.deviceName ?? run.deviceId}
                  </p>
                  <p className="text-[9.5px] text-muted">
                    {run.scenarioName} · {formatNumber(run.generatedCount ?? 0)} pts
                  </p>
                </div>
                <StatusBadge status={run.state} dot={false} className="text-[9px] px-1.5 py-0.5" />
              </div>
            ))}
            {runs.length === 0 && (
              <p className="px-5 py-6 text-center text-[11.5px] text-muted">No runs yet.</p>
            )}
          </div>
        </Card>
      </div>

      <ScenarioModal
        open={scenarioOpen}
        scenario={scenarioModal}
        onClose={() => {
          setScenarioOpen(false);
          setScenarioModal(null);
        }}
        onSaved={() => scenariosQuery.refetch()}
      />

      <RunControlsModal
        open={Boolean(controlsRun)}
        run={controlsRun}
        device={controlsDevice}
        onClose={() => setControlsRun(null)}
      />

      <Modal
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        title={`Archive "${archiveTarget?.name}"?`}
        description="Archived scenarios disappear from the library. Active runs must be stopped first."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setArchiveTarget(null)} disabled={archiving}>
              Cancel
            </Button>
            <Button variant="danger" icon={Trash2} loading={archiving} onClick={onArchiveScenario}>
              Archive scenario
            </Button>
          </>
        }
      />
    </div>
  );
}
