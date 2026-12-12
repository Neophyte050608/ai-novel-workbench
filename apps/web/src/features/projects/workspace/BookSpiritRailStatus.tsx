import { useCallback, useRef, useState, type ComponentProps } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { WorkbenchShell } from '../../../shared/ui/workbench';
import type { BookSpiritLive2DMood } from '../../../shared/ui/book-spirit';
import { dispatchBookSpiritCommand, type BookSpiritCommand } from '../../../shared/book-spirit/bookSpiritBus';
import { BookSpiritDeskCompanion } from './BookSpiritDeskCompanion';
import { readBookSpiritPrefs, type BookSpiritDockPrefs } from './bookSpiritCompanionModel';
import type { WorkspaceSection } from '../../../shared/navigation/workspaceLocation';
import type { WorkspaceJumpPatch } from './ProjectWorkspace';

export function BookSpiritRailStatus({ projectId, onSectionChange, ...shell }: Omit<ComponentProps<typeof WorkbenchShell>, 'companion'> & {
  projectId: string; onSectionChange: (section: WorkspaceSection, patch?: WorkspaceJumpPatch) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(0);
  const [mood, setMood] = useState<BookSpiritLive2DMood>('idle');
  const [homeToken, setHomeToken] = useState(0);
  const [prefs, setPrefs] = useState<BookSpiritDockPrefs>(readBookSpiritPrefs);
  const clearanceHost = useRef<HTMLDivElement>(null);
  const navigate = useCallback((section: WorkspaceSection, command: BookSpiritCommand, patch?: WorkspaceJumpPatch) => {
    if (section !== shell.activeKey || patch) onSectionChange(section, patch);
    dispatchBookSpiritCommand(projectId, command);
  }, [onSectionChange, projectId, shell.activeKey]);
  const label = mood === 'writing' ? '正在执笔推演' : prefs.minimized ? '灵印静写' : prefs.position ? '随案驻留' : '案头伴写';
  return <div ref={clearanceHost} className="spirit-workbench-companion-clearance" data-companion-side={prefs.side}
    data-companion-minimized={prefs.minimized}>
    <WorkbenchShell {...shell} companion={<div className="spirit-workbench-companion-home">
    <div className="spirit-workbench-spirit-lite paper-toolbar--center" data-book-spirit-trigger="true">
      <button type="button" className="spirit-workbench-spirit-lite__call paper-toolbar--center paper-list-item" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <span className="spirit-workbench-spirit-lite__dot" aria-hidden="true" />
        <span className="spirit-workbench-spirit-lite__copy"><strong>案头书灵 · Ctrl+K</strong><small>{pending > 0 ? `${label} · ${pending} 笺待审` : label}</small></span>
      </button>
      <Button theme="borderless" size="small" onClick={() => setHomeToken(value => value + 1)}>归位</Button>
    </div>
    <BookSpiritDeskCompanion projectId={projectId} activeSection={shell.activeKey as WorkspaceSection}
      open={open} onOpenChange={setOpen} onNavigateAndDispatch={navigate} onPendingCountChange={setPending}
      onMoodChange={setMood} homeToken={homeToken} onDockPrefsChange={setPrefs} clearanceHost={clearanceHost} />
    </div>} />
  </div>;
}
