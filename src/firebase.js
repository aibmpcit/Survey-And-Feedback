import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";
import { getAuth } from "firebase/auth";

// Barbaza Cooperative Firebase Configuration (User Provided)
const firebaseConfig = {
  apiKey: "AIzaSyBfA9zU7MWsTi_IiPR7scV60b_Fb-miiOk",
  authDomain: "survey-and-feedback.firebaseapp.com",
  databaseURL: "https://survey-and-feedback-default-rtdb.firebaseio.com",
  projectId: "survey-and-feedback",
  storageBucket: "survey-and-feedback.firebasestorage.app",
  messagingSenderId: "103976840645",
  appId: "1:103976840645:web:e25c0afbe726b643dd2fac",
  measurementId: "G-W18X49MXM6"
};

const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
export const auth = getAuth(app);
