import ReactDOM from 'react-dom/client';
import { start } from './start';
import './index.css';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('No #root element to mount the dashboard in');

void start(ReactDOM.createRoot(rootElement), import.meta.env.VITE_API_MODE);
