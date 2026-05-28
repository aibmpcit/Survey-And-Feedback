import { db } from './firebase';
import { ref, push, set } from 'firebase/database';

export const addNotification = async ({ type, message, userId = '', userEmail = '', surveyId = '' }) => {
  const notificationsRef = ref(db, 'notifications');
  const newNotificationRef = push(notificationsRef);
  const timestamp = new Date().toISOString();

  await set(newNotificationRef, {
    type,
    message,
    userId,
    userEmail,
    surveyId: type === 'survey' ? surveyId : '',
    timestamp
  });
};
