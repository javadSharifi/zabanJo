import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initPwaUpdate } from './services/pwaUpdate';

initPwaUpdate();

createRoot(document.getElementById('root')!).render(<App />);
