import React from 'react';
import BackButton from '../components/Common/BackButton';
import NotificationsSettings from '../components/Settings/NotificationsSettings';

/** Standalone Notifications page reached directly from the account dropdown menu. */
const NotificationsPage: React.FC = () => (
  <div className="w-full max-w-3xl mx-auto">
    <BackButton />
    <NotificationsSettings />
  </div>
);

export default NotificationsPage;
