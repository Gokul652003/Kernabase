import { Link } from 'react-router-dom';
import { Database, Plug, Trash2 } from 'lucide-react';
import { formatBytes } from '../lib/format';
import type { DatabaseOverview, Project } from '../types';

interface ProjectCardProps {
  project: Project;
  /** Missing while it loads, and always for connected databases. */
  overview: DatabaseOverview | undefined;
  onDelete: () => void;
}

const CREATED = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function mcpLabel(project: Project): string {
  if (!project.mcpEnabled) return 'AI access off';
  return project.mcpAllowWrite || project.mcpAllowSchema ? 'AI can make changes' : 'AI can read';
}

export function ProjectCard({ project, overview, onDelete }: ProjectCardProps) {
  const address = `${project.dbUser}@${project.host}:${project.port}/${project.database}`;
  let detail = 'Managed database';
  if (!project.isManaged) detail = address;
  else if (overview) {
    detail = `${overview.tableCount} ${overview.tableCount === 1 ? 'table' : 'tables'}, ${formatBytes(overview.databaseBytes)}`;
  }

  return (
    <div className="group relative flex min-w-0 flex-col rounded-lg border border-border bg-surface p-4 transition-colors hover:border-border-strong hover:bg-surface-hover">
      <div className="flex items-center gap-2 pr-8">
        <Database size={15} className="shrink-0 text-accent" />
        {/* The link's ::after covers the card, so all of it is clickable without nesting buttons. */}
        <Link
          to={`/projects/${project.id}`}
          className="truncate text-sm font-medium text-text after:absolute after:inset-0 after:rounded-lg"
        >
          {project.name}
        </Link>
      </div>
      <p className={`mt-1.5 truncate text-xs text-text-dim ${project.isManaged ? '' : 'font-mono'}`} title={project.isManaged ? undefined : address}>
        {detail}
      </p>
      <div className="mt-4 flex items-center justify-between gap-3 text-xs text-text-subtle">
        <span className={`flex items-center gap-1.5 ${project.mcpEnabled ? 'text-text-dim' : ''}`}>
          <Plug size={12} className={project.mcpEnabled ? 'text-accent' : ''} />
          {mcpLabel(project)}
        </span>
        <span>Created {CREATED.format(new Date(project.createdAt))}</span>
      </div>
      <button
        onClick={onDelete}
        aria-label={`Delete project ${project.name}`}
        title="Delete project"
        className="absolute right-2.5 top-2.5 rounded p-1.5 text-text-subtle opacity-0 transition-opacity hover:bg-danger/10 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}
