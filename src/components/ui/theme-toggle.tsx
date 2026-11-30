import { useTheme } from '@/app/providers/ThemeProvider'
import { Sun, Moon, Laptop } from 'lucide-react'
import { Button } from './button'

export function ThemeToggle() {
  const { theme, setTheme } = useTheme()

  return (
    <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/50 p-1">
      <Button
        variant={theme === 'light' ? 'secondary' : 'ghost'}
        size="icon"
        className="h-7 w-7 rounded-md"
        onClick={() => setTheme('light')}
        title="Mode Terang"
        aria-label="Mode Terang"
      >
        <Sun className="h-4 w-4" />
      </Button>
      <Button
        variant={theme === 'dark' ? 'secondary' : 'ghost'}
        size="icon"
        className="h-7 w-7 rounded-md"
        onClick={() => setTheme('dark')}
        title="Mode Gelap"
        aria-label="Mode Gelap"
      >
        <Moon className="h-4 w-4" />
      </Button>
      <Button
        variant={theme === 'system' ? 'secondary' : 'ghost'}
        size="icon"
        className="h-7 w-7 rounded-md"
        onClick={() => setTheme('system')}
        title="Ikuti Sistem"
        aria-label="Ikuti Sistem"
      >
        <Laptop className="h-4 w-4" />
      </Button>
    </div>
  )
}
