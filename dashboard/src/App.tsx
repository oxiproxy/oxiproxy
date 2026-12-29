import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthProvider';
import { ToastProvider } from './contexts/ToastProvider';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import { TableSkeleton } from './components/Skeleton';

const Clients = lazy(() => import('./pages/Clients'));
const Proxies = lazy(() => import('./pages/Proxies'));
const Users = lazy(() => import('./pages/Users'));
const Traffic = lazy(() => import('./pages/Traffic'));
const Settings = lazy(() => import('./pages/Settings'));
const Nodes = lazy(() => import('./pages/Nodes'));
const Subscriptions = lazy(() => import('./pages/Subscriptions'));
const UserSubscriptions = lazy(() => import('./pages/UserSubscriptions'));
const MySubscription = lazy(() => import('./pages/MySubscription'));

function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route
              path="/*"
              element={
                <ProtectedRoute>
                  <Layout>
                    <Suspense fallback={<TableSkeleton />}>
                      <Routes>
                        <Route path="/" element={<Dashboard />} />
                        <Route path="/clients" element={<Clients />} />
                        <Route path="/proxies" element={<Proxies />} />
                        <Route path="/traffic" element={<Traffic />} />
                        <Route
                          path="/users"
                          element={
                            <ProtectedRoute requireAdmin>
                              <Users />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/settings"
                          element={
                            <ProtectedRoute requireAdmin>
                              <Settings />
                            </ProtectedRoute>
                          }
                        />
                        <Route path="/nodes" element={<Nodes />} />
                        <Route path="/my-subscription" element={<MySubscription />} />
                        <Route
                          path="/subscriptions"
                          element={
                            <ProtectedRoute requireAdmin>
                              <Subscriptions />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/user-subscriptions"
                          element={
                            <ProtectedRoute requireAdmin>
                              <UserSubscriptions />
                            </ProtectedRoute>
                          }
                        />
                        <Route path="*" element={<Navigate to="/" replace />} />
                      </Routes>
                    </Suspense>
                  </Layout>
                </ProtectedRoute>
              }
            />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}

export default App;
