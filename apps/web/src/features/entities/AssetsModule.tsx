import { confirmUnsavedNavigation } from '../../shared/hooks/unsavedChangesRegistry';
import './entityPaper.css';
import { useState } from 'react';
import { Button, Space } from '@douyinfe/semi-ui';
import { t } from '../../shared/i18n';
import { SheenCard } from '../../shared/ui/book-spirit';
import { moduleConfigs } from './config';
import { EntityModule } from './EntityModule';
import type { StoryEntityKind } from '@ai-novel/shared-types';

export function AssetsModule({ projectId, onOpenPreparation, onRecordsChanged }: { projectId: string; onOpenPreparation?: (kind: StoryEntityKind) => void; onRecordsChanged?: () => void | Promise<void> }) {
  const [kind, setKind] = useState<'storyItems' | 'abilities'>('storyItems');
  function switchKind(next: typeof kind) { if (next !== kind && confirmUnsavedNavigation()) setKind(next); }
  return <div className="spirit-assets-module"><SheenCard className="spirit-entity-filter paper-card paper-card--flat"><Space><Button theme={kind === 'storyItems' ? 'solid' : 'light'} type={kind === 'storyItems' ? 'primary' : 'tertiary'} onClick={() => switchKind('storyItems')}>{t('modules.storyItems.switchLabel')}</Button><Button theme={kind === 'abilities' ? 'solid' : 'light'} type={kind === 'abilities' ? 'primary' : 'tertiary'} onClick={() => switchKind('abilities')}>{t('modules.abilities.switchLabel')}</Button></Space></SheenCard><EntityModule key={`${projectId}:${kind}`} projectId={projectId} config={moduleConfigs[kind]} onOpenPreparation={onOpenPreparation} onRecordsChanged={onRecordsChanged} /></div>;
}
