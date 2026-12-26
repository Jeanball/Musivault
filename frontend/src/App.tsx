import { Route, Routes } from 'react-router'
import { CookiesProvider } from 'react-cookie';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { useState, useEffect } from 'react';
import CollectionPage from './pages/CollectionPage'
import LoginPage from './pages/LoginPage'
import SignupPage from './pages/SignupPage'
import MasterPage from './pages/MasterPage';
import ReleasePage from './pages/ReleasePage';
import ArtistAlbumsPage from './pages/ArtistAlbumsPage';
import SettingsPage from './pages/SettingsPage';
import NotificationsPage from './pages/NotificationsPage';
import AdminPage from './pages/AdminPage';
import AdminTasksPage from './pages/AdminTasksPage';
import AdminTaskLogsPage from './pages/AdminTaskLogsPage';
import HomePage from './pages/HomePage';
import AlbumDetailPage from './pages/AlbumDetailPage';
import DiscoverPage from './pages/DiscoverPage';
import ReleasesPage from './pages/ReleasesPage';
import RecordShopsPage from './pages/RecordShopsPage';
import ConcertsPage from './pages/ConcertsPage';
import StatsPage from './pages/StatsPage';
import WantlistPage from './pages/WantlistPage';
import SharedCollectionLayout from './components/Layout/SharedCollectionLayout';
import { ThemeProvider } from './context/ThemeContext';
import { PwaInstallProvider } from './context/PwaInstallContext';
import PrivateLayout from './components/Layout/PrivateLayout';
import PublicLayout from './components/Layout/PublicLayout';
import WhatsNewModal from './components/Modal/WhatsNewModal';
import PwaInstallModal from './components/Modal/PwaInstallModal';
import { useWhatsNew } from './hooks/useWhatsNew';

const App = () => {
  // Responsive toast position: top on mobile, bottom-right on desktop
  const [isMobile, setIsMobile] = useState(window.innerWidth < 1024);

  // What's New release notes
  const { showModal, entries, dismiss, currentVersion } = useWhatsNew();

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 1024);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return (
    <ThemeProvider>
      <PwaInstallProvider>
      <CookiesProvider>
        <div >
          <Routes>
            {/* Public Routes - Forced Dark Theme */}
            <Route element={<PublicLayout />}>
              <Route path="/" element={<LoginPage />} />
              <Route path='/login' element={<LoginPage />} />
              <Route path='/signup' element={<SignupPage />} />
            </Route>

            {/* Shared Collection - No auth required */}
            <Route path="/shared/:shareId" element={<SharedCollectionLayout />} />

            {/* Protected Routes - User Theme */}
            <Route path="/app" element={<PrivateLayout />}>
              <Route index element={<HomePage />} />
              <Route path="collection" element={<CollectionPage />} />
              <Route path="wantlist" element={<WantlistPage />} />
              <Route path="stats" element={<StatsPage />} />
              <Route path="album/:itemId" element={<AlbumDetailPage />} />
              <Route path="master/:masterId" element={<MasterPage />} />
              <Route path="release/:releaseId" element={<ReleasePage />} />
              <Route path="artist/:artistId" element={<ArtistAlbumsPage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="admin" element={<AdminPage />} />
              <Route path="admin/tasks" element={<AdminTasksPage />} />
              <Route path="admin/tasks/logs" element={<AdminTaskLogsPage />} />
              <Route path="discover" element={<DiscoverPage />} />
              <Route path="discover/releases" element={<ReleasesPage />} />
              <Route path="discover/shops" element={<RecordShopsPage />} />
              <Route path="discover/concerts" element={<ConcertsPage />} />
            </Route>
          </Routes>
        </div>

        {/* What's New Modal */}
        {showModal && (
          <WhatsNewModal
            entries={entries}
            currentVersion={currentVersion}
            onDismiss={dismiss}
          />
        )}

        {/* Web App Install Guide Modal */}
        <PwaInstallModal />

        {/* Global Toast Container - Top on mobile, bottom-right on desktop */}
        <ToastContainer
          position={isMobile ? "top-center" : "bottom-right"}
          autoClose={3000}
          hideProgressBar={false}
          newestOnTop
          closeOnClick
          pauseOnFocusLoss
          draggable
          pauseOnHover
          theme="colored"
        />
      </CookiesProvider>
      </PwaInstallProvider>
    </ThemeProvider>
  )
}

export default App
