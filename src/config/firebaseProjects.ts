/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type WmsFirebaseProjectKey = "admin" | "slit" | "coil" | "rm" | "fleet";

export interface WmsFirebaseProjectConfig {
  key: WmsFirebaseProjectKey;
  appName: string;
  label: string;
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
  firestoreDatabaseId: "(default)";
}

/**
 * 5-Project Multi-Firebase Architecture (Spark Free Tier · Standard Edition · (default) DB)
 * Isolates daily Firestore Read/Write quotas by operational department so all 110 employees
 * operate comfortably within 5x free-tier quotas (250k Reads / 100k Writes / 5 GB combined)
 * while leaving the legacy backup project (`winter-planet-qdzmz`) completely untouched.
 */
export const WMS_FIREBASE_PROJECTS: Record<WmsFirebaseProjectKey, WmsFirebaseProjectConfig> = {
  admin: {
    key: "admin",
    appName: "wms-admin",
    label: "Admin & Workforce Core",
    apiKey: "AIzaSyCBNVKg1wUZn1Is-SPHEQolkivo1y3xBUc",
    authDomain: "tmt-wms-admin.firebaseapp.com",
    projectId: "tmt-wms-admin",
    storageBucket: "tmt-wms-admin.firebasestorage.app",
    messagingSenderId: "852488241406",
    appId: "1:852488241406:web:6cab8b249a3f672c4de5af",
    measurementId: "G-13VSF9YNQ4",
    firestoreDatabaseId: "(default)",
  },
  slit: {
    key: "slit",
    appName: "wms-slit",
    label: "Slit Film Warehouse",
    apiKey: "AIzaSyBxNjO0_6qRJFiZWW-5GRg8VVeoF-F1-YA",
    authDomain: "tmt-wms-slit.firebaseapp.com",
    projectId: "tmt-wms-slit",
    storageBucket: "tmt-wms-slit.firebasestorage.app",
    messagingSenderId: "673335853420",
    appId: "1:673335853420:web:e0fe9d31c08c9136a03349",
    measurementId: "G-NDFLYXXJQ1",
    firestoreDatabaseId: "(default)",
  },
  coil: {
    key: "coil",
    appName: "wms-coil",
    label: "Steel Coil Warehouse",
    apiKey: "AIzaSyADiYzf7xCCU_nTgT72os0_U1TCUQZhYu8",
    authDomain: "tmt-wms-coil.firebaseapp.com",
    projectId: "tmt-wms-coil",
    storageBucket: "tmt-wms-coil.firebasestorage.app",
    messagingSenderId: "818813898964",
    appId: "1:818813898964:web:2d66ed091ceec65a50eb41",
    measurementId: "G-V5YXQMXXSD",
    firestoreDatabaseId: "(default)",
  },
  rm: {
    key: "rm",
    appName: "wms-rm",
    label: "RM Steel Sheet Warehouse",
    apiKey: "AIzaSyCWBQx1tEE_PNOTU-BXJ8laCXi9Q3SlVKM",
    authDomain: "tmt-wms-rm.firebaseapp.com",
    projectId: "tmt-wms-rm",
    storageBucket: "tmt-wms-rm.firebasestorage.app",
    messagingSenderId: "875486705435",
    appId: "1:875486705435:web:ce4d35729a081c608a05be",
    measurementId: "G-WQ4PPSW50R",
    firestoreDatabaseId: "(default)",
  },
  fleet: {
    key: "fleet",
    appName: "wms-fleet",
    label: "Fleet & Material Handling",
    apiKey: "AIzaSyBP3HYmFTcbeh4Es6y1V9URsfk4mSxqMVE",
    authDomain: "tmt-wms-fleet.firebaseapp.com",
    projectId: "tmt-wms-fleet",
    storageBucket: "tmt-wms-fleet.firebasestorage.app",
    messagingSenderId: "652412568123",
    appId: "1:652412568123:web:a27b2977289735252b521e",
    measurementId: "G-SB0TH42W4Z",
    firestoreDatabaseId: "(default)",
  },
};

export function getFirestoreRestBase(projectKey: WmsFirebaseProjectKey): string {
  const cfg = WMS_FIREBASE_PROJECTS[projectKey];
  return `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents`;
}

export function getFirebaseConsoleDataUrl(projectKey: WmsFirebaseProjectKey): string {
  const cfg = WMS_FIREBASE_PROJECTS[projectKey];
  return `https://console.firebase.google.com/project/${cfg.projectId}/firestore/databases/-default-/data`;
}
