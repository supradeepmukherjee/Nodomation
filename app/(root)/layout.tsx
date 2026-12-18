import { requireAuth } from '@/modules/auth/actions';
import { AppShell } from '@/modules/workflows/components/app-shell';
import React from 'react';

const AppLayout = async ({ children }: { children: React.ReactNode }) => {
    const user = await requireAuth();
    return (
        <AppShell user={user}>
            {children}
        </AppShell>
    )
}

export default AppLayout