import { ThemeProvider } from '@/theme/ThemeContext';

export default function App(): JSX.Element {
  return (
    <ThemeProvider>
      <div className="flex h-screen flex-col bg-white">
        <div className="flex justify-end p-6">
          <span className="text-lg font-bold text-gray-800">Tank-AI</span>
        </div>
      </div>
    </ThemeProvider>
  );
}
