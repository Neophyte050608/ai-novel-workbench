import React, { type ReactNode } from 'react';
import { afterEach } from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as testingRender, renderHook as testingRenderHook } from '@testing-library/react';
export { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';

const clients = new Set<QueryClient>();
export function queryTestWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: {
    retry: false, staleTime: 30_000, gcTime: Infinity, refetchOnWindowFocus: false,
  } } });
  clients.add(client);
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}
afterEach(() => { clients.forEach(client => client.clear()); clients.clear(); });
export const render: typeof testingRender = (ui, options) => testingRender(ui, { wrapper: queryTestWrapper(), ...options });
export const renderHook: typeof testingRenderHook = (callback, options) => testingRenderHook(callback, { wrapper: queryTestWrapper(), ...options });
