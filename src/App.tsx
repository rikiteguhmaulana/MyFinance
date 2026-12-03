import { RouterProvider } from 'react-router-dom';
import { QueryProvider } from '@/app/providers/QueryProvider';
import { ThemeProvider } from '@/app/providers/ThemeProvider';
import { AuthProvider } from '@/contexts/AuthContext';
import { FamilyProvider } from '@/contexts/FamilyContext';
import { router } from '@/app/router';

export default function App() {
  return (
    <ThemeProvider>
      <QueryProvider>
        <AuthProvider>
          <FamilyProvider>
            <RouterProvider router={router} />
          </FamilyProvider>
        </AuthProvider>
      </QueryProvider>
    </ThemeProvider>
  );
}
