import type { EntityRecord } from './model';
import { StoryEntityCompletionPanel } from './StoryEntityCompletionPanel';

export function CharacterCompletionPanel(props: {
  projectId: string; character: EntityRecord; disabled: boolean; onApplied: () => Promise<void>; completionTrigger?: number;
}) {
  return <StoryEntityCompletionPanel projectId={props.projectId} entity={props.character} kind="characters" disabled={props.disabled} onApplied={props.onApplied} completionTrigger={props.completionTrigger} />;
}
