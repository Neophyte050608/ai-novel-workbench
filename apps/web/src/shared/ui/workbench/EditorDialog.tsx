import { Modal } from '@douyinfe/semi-ui';
import type { ComponentProps, ReactNode } from 'react';
import './editorDialog.css';

type EditorDialogProps = {
  title: ReactNode;
  visible: boolean;
  onCancel: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'standard' | 'wide' | 'reading';
};
const widths = { standard: 720, wide: 1000, reading: 1440 } as const;

/** Shared presentation only: domain editors retain ownership of save and discard. */
export function EditorDialog({ size = 'standard', footer = null, ...props }: EditorDialogProps) {
  const modalProps: ComponentProps<typeof Modal> = {
    ...props,
    footer,
    centered: true,
    maskClosable: false,
    closeOnEsc: true,
    keepDOM: false,
    width: `min(${widths[size]}px, calc(100vw - 48px))`,
    className: `spirit-editor-dialog spirit-editor-dialog--${size}`,
    bodyStyle: { minWidth: 0 },
  };
  return <Modal {...modalProps} />;
}
import '../semi/semiTheme.css';
import './formLayout.css';
