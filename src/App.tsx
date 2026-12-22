import { useCallback, useEffect, useState } from "react";
import { Landing } from "@/components/Landing";
import { Game } from "@/components/Game";
import {
  choose as chooseOnBackend,
  createRun as createRunOnBackend,
  deleteRun as deleteRunOnBackend,
  deleteSave as deleteSaveOnBackend,
  detectBackend,
  getRun,
  listAllSaves,
  listRuns as listRunsOnBackend,
  resumeSave as resumeSaveOnBackend,
} from "@/lib/backend";
import type { NewRunPayload, Run, RunBundle, SavePoint } from "@/types";

function App() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [saves, setSaves] = useState<SavePoint[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [bundle, setBundle] = useState<RunBundle | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadRuns = useCallback(async () => {
    setLoadingRuns(true);
    try {
      setRuns(await listRunsOnBackend());
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoadingRuns(false);
    }
    try {
      setSaves(await listAllSaves());
    } catch {
      // Chapters are optional on the page; keep the last list if the request fails.
    }
  }, []);

  useEffect(() => {
    detectBackend().then((mode) => setOffline(mode === "offline"));
    loadRuns();
  }, [loadRuns]);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("run");
    if (id) resumeRun(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const createRun = async (payload: NewRunPayload) => {
    setCreating(true);
    setError(null);
    try {
      const data = await createRunOnBackend(payload);
      setBundle(data);
      window.history.replaceState({}, "", `?run=${data.run.id}`);
      loadRuns();
    } catch {
      setError("The story could not start. Try again.");
    } finally {
      setCreating(false);
    }
  };

  const resumeRun = async (id: string) => {
    setError(null);
    try {
      const data = await getRun(id);
      setBundle(data);
      window.history.replaceState({}, "", `?run=${data.run.id}`);
    } catch {
      setError("That journey could not be loaded.");
    }
  };

  const deleteRun = async (id: string) => {
    setRuns((prev) => prev.filter((r) => r.id !== id));
    try {
      await deleteRunOnBackend(id);
    } catch {
      setError("Could not delete that journey.");
    }
    loadRuns();
  };

  const resumeSave = async (saveId: number) => {
    setError(null);
    try {
      const data = await resumeSaveOnBackend(saveId);
      setBundle(data);
      window.history.replaceState({}, "", `?run=${data.run.id}`);
      loadRuns();
    } catch {
      setError("That save could not be opened.");
    }
  };

  const deleteSave = async (id: number) => {
    setSaves((prev) => prev.filter((s) => s.id !== id));
    try {
      await deleteSaveOnBackend(id);
    } catch {
      setError("Could not delete that chapter.");
    }
    loadRuns();
  };

  const choose = async (index: number) => {
    if (!bundle) return;
    setBusy(true);
    setError(null);
    try {
      setBundle(await chooseOnBackend(bundle.run.id, index));
    } catch {
      setError("The road stalled. Try that choice again.");
    } finally {
      setBusy(false);
    }
  };

  const exit = () => {
    setBundle(null);
    window.history.replaceState({}, "", window.location.pathname);
    loadRuns();
  };

  return (
    <>
      {bundle ? (
        <Game
          run={bundle.run}
          scenes={bundle.scenes}
          busy={busy}
          offline={offline}
          onChoose={choose}
          onExit={exit}
          onRestart={exit}
          onResumeSave={resumeSave}
        />
      ) : (
        <Landing
          runs={runs}
          saves={saves}
          loadingRuns={loadingRuns}
          creating={creating}
          offline={offline}
          onCreate={createRun}
          onResume={resumeRun}
          onResumeSave={resumeSave}
          onDelete={deleteRun}
          onDeleteSave={deleteSave}
        />
      )}

      {error && (
        <div className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 z-50 w-max max-w-[90vw] -translate-x-1/2 rounded-full border border-destructive/40 bg-card px-4 py-2 text-center text-[12px] text-destructive shadow-lg">
          {error}
        </div>
      )}
    </>
  );
}

export default App;
