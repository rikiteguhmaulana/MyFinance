import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AppLayout } from '@/app/layouts/AppLayout';
import { ProtectedRoute, GuestRoute } from '@/components/auth/RouteGuards';
import { DashboardPage } from '@/features/dashboard/pages/DashboardPage';
import { AccountsPage } from '@/features/accounts/pages/AccountsPage';
import { TransactionsPage } from '@/features/transactions/pages/TransactionsPage';
import { BudgetsPage } from '@/features/budgets/pages/BudgetsPage';
import { BillsPage } from '@/features/bills/pages/BillsPage';
import { DebtsPage } from '@/features/debts/pages/DebtsPage';
import { WishlistPage } from '@/features/wishlist/pages/WishlistPage';
import { ReportsPage } from '@/features/reports/pages/ReportsPage';
import { SettingsPage } from '@/features/settings/pages/SettingsPage';
import { UsersManagementPage } from '@/features/users/pages/UsersManagementPage';
import { Login } from '@/pages/auth/Login';
import { Register } from '@/pages/auth/Register';
import { AuthCallback } from '@/pages/auth/Callback';
import { FamilySettings } from '@/pages/settings/FamilySettings';
import { AcceptInvite } from '@/pages/invitations/AcceptInvite';

export const router = createBrowserRouter(
  [
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      {
        index: true,
        element: <DashboardPage />,
      },
      {
        path: 'dashboard',
        element: <Navigate to="/" replace />,
      },
      {
        path: 'accounts',
        element: <AccountsPage />,
      },
      {
        path: 'transactions',
        element: <TransactionsPage />,
      },
      {
        path: 'budgets',
        element: <BudgetsPage />,
      },
      {
        path: 'bills',
        element: <BillsPage />,
      },
      {
        path: 'debts',
        element: <DebtsPage />,
      },
      {
        path: 'wishlist',
        element: <WishlistPage />,
      },
      {
        path: 'reports',
        element: <ReportsPage />,
      },
      {
        path: 'settings',
        element: <SettingsPage />,
      },
      {
        path: 'settings/family',
        element: <FamilySettings />,
      },
      {
        path: 'users',
        element: <UsersManagementPage />,
      },
    ],
  },
  {
    path: '/login',
    element: (
      <GuestRoute>
        <Login />
      </GuestRoute>
    ),
  },
  {
    path: '/register',
    element: (
      <GuestRoute>
        <Register />
      </GuestRoute>
    ),
  },
  {
    path: '/auth/callback',
    element: <AuthCallback />,
  },
  {
    path: '/invite',
    element: <AcceptInvite />,
  },
  {
    path: '*',
    element: <Navigate to="/" replace />,
  },
],
{
  basename: import.meta.env.BASE_URL,
});
