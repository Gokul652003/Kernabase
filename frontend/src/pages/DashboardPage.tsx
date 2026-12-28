import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CircleUserRound, Database, LogOut, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { NewProjectPanel } from '../components/NewProjectPanel';
import { ProjectCard } from '../components/ProjectCard';
import { RefreshButton } from '../components/RefreshButton';
import { ProjectCardsSkeleton } from '../components/Skeleton';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { useTheme } from '../hooks/useTheme';
import { api } from '../lib/api';
import type { DatabaseOverview, NewProjectDraft, Project } from '../types';

export function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [projects, setProjects] = useState<Project[]>([]);
  const [overviews, setOverviews] = useState<Record<string, DatabaseOverview>>({});
  const { preference, resolvedTheme, setPreference } = useTheme();
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setProjects(await api.listProjects());
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  // One at a time, so opening the dashboard never holds connections to every database at
  // once. Connected projects are skipped: their server may be slow, or not there at all.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (const project of projects.filter((p) => p.isManaged)) {
        if (cancelled) return;
        try {
          const overview = await api.getOverview(project.id);
          if (!cancelled) setOverviews((prev) => ({ ...prev, [project.id]: overview }));
        } catch {
          // The card simply goes without its size; opening the project reports the problem.
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projects]);

  async function handleCreate(draft: NewProjectDraft) {
    const { project, password } = await api.createProject(draft);
    setModalOpen(false);
    toast.success(`Project "${project.name}" created`);
    await load();
    if (password) {
      // A provisioned password is shown once and cannot be read back, so land on the
      // page that displays it rather than making the user rotate one they never saw.
      // Router state is deliberate: it survives the navigation but not a reload.
      navigate(`/projects/${project.id}/settings`, { state: { revealedPassword: password } });
      return;
    }
    navigate(`/projects/${project.id}`);
  }

  async function handleDelete(project: Project) {
    const consequence = project.isManaged
      ? 'Its managed database and all data in it will be permanently deleted.'
      : 'This only removes it from Kernabase — your external database is untouched.';
    if (!confirm(`Delete project "${project.name}"? ${consequence}`)) return;
    try {
      await api.deleteProject(project.id);
      toast.success(`Project "${project.name}" removed`);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  function handleLogout() {
    logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="flex h-full flex-col bg-bg">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <Database size={16} className="text-accent" />
          <span className="text-sm font-medium tracking-tight text-text">Kernabase</span>
        </div>
        <div className="flex items-center gap-3">
          <Link
            to="/account"
            title="Account"
            aria-label="Account"
            className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-text-dim transition-colors hover:bg-overlay-3 hover:text-text"
          >
            <CircleUserRound size={15} />
            <span className="hidden sm:inline">{user?.email}</span>
          </Link>
          <ThemeSwitcher preference={preference} resolvedTheme={resolvedTheme} onChange={setPreference} />
          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs text-text-dim transition-colors hover:bg-overlay-3 hover:text-text"
          >
            <LogOut size={13} /> Log out
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-4xl flex-1 overflow-y-auto px-4 py-8 sm:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-medium text-text">Projects</h1>
            <p className="text-xs text-text-subtle">Create a managed database or connect one you already have.</p>
          </div>
          <div className="flex items-center gap-2">
            <RefreshButton onClick={() => void load()} busy={loading} label="Refresh projects" showLabel />
            <button
              onClick={() => setModalOpen(true)}
              className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-fg shadow-sm transition hover:brightness-110"
            >
              <Plus size={16} /> New project
            </button>
          </div>
        </div>

        {loading && projects.length === 0 && <ProjectCardsSkeleton />}

        {!loading && projects.length === 0 && (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border py-16 text-center text-sm text-text-dim">
            <Database size={24} className="text-text-subtle" />
            No projects yet — create your first database.
          </div>
        )}

        <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${loading ? 'opacity-60' : ''}`}>
          {projects.map((p) => (
            <ProjectCard key={p.id} project={p} overview={overviews[p.id]} onDelete={() => void handleDelete(p)} />
          ))}
        </div>
      </div>

      {modalOpen && <NewProjectPanel onClose={() => setModalOpen(false)} onCreate={handleCreate} />}
    </div>
  );
}
