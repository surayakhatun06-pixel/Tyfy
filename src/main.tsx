import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { refreshBoardUrl } from './utils/scraperBridge';

createRoot(document.getElementById('root')!).render(<App />);

// Pick up a new scraper link without anyone refreshing the page
void refreshBoardUrl();
setInterval(() => void refreshBoardUrl(), 120_000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void refreshBoardUrl();
});
