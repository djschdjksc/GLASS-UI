import React, { createContext, useContext, useState, useCallback } from 'react';
import { preferencesStorage, DEFAULT_PREFERENCES } from '../services/settings/preferencesStorage';
import type { AppPreferences, PrintEngineMode } from '../services/db/schema';

interface SettingsContextType {
  preferences: AppPreferences;
  rowHeightPx: number;
  defaultPrinter: string;
  printEngineMode: PrintEngineMode;
  setDefaultPrinter: (printerName: string) => void;
  setPrintEngineMode: (mode: PrintEngineMode) => void;
  updatePreferences: (updates: Partial<AppPreferences>) => void;
  setTableRowHeight: (mode: 'compact' | 'normal' | 'spacious', customPx?: number) => void;
  setColumnWidth: (colKey: string, widthPx: number) => void;
  resetPreferences: () => void;
}

const SettingsContext = createContext<SettingsContextType | null>(null);

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [preferences, setPreferences] = useState<AppPreferences>(() => {
    const prefs = preferencesStorage.getPreferences();
    const storedPrinter = localStorage.getItem('default_printer');
    if (storedPrinter && !prefs.defaultPrinter) {
      prefs.defaultPrinter = storedPrinter;
    }
    return prefs;
  });

  const updatePreferences = useCallback((updates: Partial<AppPreferences>) => {
    const updated = preferencesStorage.savePreferences(updates);
    if (updates.defaultPrinter !== undefined) {
      localStorage.setItem('default_printer', updates.defaultPrinter);
    }
    setPreferences({ ...updated });
  }, []);

  const setDefaultPrinter = useCallback((printerName: string) => {
    updatePreferences({ defaultPrinter: printerName });
    localStorage.setItem('default_printer', printerName);
  }, [updatePreferences]);

  const setPrintEngineMode = useCallback((mode: PrintEngineMode) => {
    updatePreferences({ printEngineMode: mode });
  }, [updatePreferences]);

  const setTableRowHeight = useCallback((mode: 'compact' | 'normal' | 'spacious', customPx?: number) => {
    const px = customPx !== undefined ? customPx : (mode === 'compact' ? 26 : mode === 'spacious' ? 42 : 32);
    updatePreferences({
      tableRowHeight: mode,
      customRowHeightPx: px
    });
  }, [updatePreferences]);

  const setColumnWidth = useCallback((colKey: string, widthPx: number) => {
    setPreferences(prev => {
      const updatedColWidths = { ...prev.columnWidths, [colKey]: widthPx };
      const next = preferencesStorage.savePreferences({ columnWidths: updatedColWidths });
      return { ...next };
    });
  }, []);

  const resetPreferences = useCallback(() => {
    const reset = preferencesStorage.savePreferences(DEFAULT_PREFERENCES);
    setPreferences({ ...reset });
  }, []);

  const defaultPrinter = preferences.defaultPrinter || localStorage.getItem('default_printer') || '';
  const printEngineMode: PrintEngineMode = preferences.printEngineMode || 'auto';
  const rowHeightPx = preferences.tableRowHeight === 'compact' ? 26 : preferences.tableRowHeight === 'spacious' ? 42 : (preferences.customRowHeightPx || 32);

  return (
    <SettingsContext.Provider
      value={{
        preferences,
        rowHeightPx,
        defaultPrinter,
        printEngineMode,
        setDefaultPrinter,
        setPrintEngineMode,
        updatePreferences,
        setTableRowHeight,
        setColumnWidth,
        resetPreferences
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return ctx;
};
