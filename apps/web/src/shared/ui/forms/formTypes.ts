import type { ComponentProps } from 'react';
import type { Form } from '@douyinfe/semi-ui';

export type SemiFormApi = Parameters<NonNullable<ComponentProps<typeof Form>['getFormApi']>>[0];
