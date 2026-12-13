// LanguageSelector.tsx
import React, { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { 
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Check } from 'lucide-react';
import { languages, getLanguageByCode } from '@/i18n/languages';
import { changeLanguageAndPersist } from '@/i18n';

const LanguageSelectorComponent = () => {
  const { i18n } = useTranslation();

  const changeLanguage = async (lng: string) => {
    try {
      await changeLanguageAndPersist(lng);
    } catch (error) {
      console.error('Failed to change language:', error);
    }
  };

  // Função para garantir que temos um idioma válido
  const getCurrentLanguage = () => {
    const lang = getLanguageByCode(i18n.language);
    // Fallback para português se não encontrar
    return lang || getLanguageByCode('pt') || languages[0];
  };

  const currentLanguage = getCurrentLanguage();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button 
          variant="ghost" 
          size="sm" 
          className="gap-2 h-9 px-2 sm:px-3 hover:bg-accent transition-colors"
          title={currentLanguage.name}
        >
          {/* Bandeira sempre visível em todos os dispositivos */}
          <span 
            className="text-lg sm:text-xl leading-none" 
            role="img" 
            aria-label={currentLanguage.name}
            aria-hidden="false"
          >
            {currentLanguage.flag}
          </span>
          
          {/* Código do idioma visível apenas em telas médias e grandes */}
          <span className="hidden sm:inline text-xs font-medium truncate">
            {currentLanguage.code.toUpperCase()}
          </span>
        </Button>
      </DropdownMenuTrigger>
      
      <DropdownMenuContent 
        align="end" 
        side="bottom"
        sideOffset={8}
        className="w-56 max-h-[70vh] overflow-y-auto bg-background border shadow-lg z-50"
        avoidCollisions={true}
      >
        {languages.map((language) => (
          <DropdownMenuItem 
            key={language.code}
            onClick={() => changeLanguage(language.code)}
            className={`cursor-pointer flex items-center justify-between px-3 py-2.5 hover:bg-accent transition-colors ${
              i18n.language === language.code ? 'bg-accent/50' : ''
            }`}
            aria-selected={i18n.language === language.code}
          >
            <div className="flex items-center gap-3 flex-1">
              {/* Bandeira no dropdown - sempre visível */}
              <span 
                className="text-xl leading-none min-w-[24px]" 
                role="img" 
                aria-label={`${language.name} - ${language.country}`}
              >
                {language.flag}
              </span>
              
              <div className="flex flex-col flex-1 min-w-0">
                <span className="font-medium text-sm truncate">
                  {language.name}
                </span>
                <span className="text-xs text-muted-foreground truncate">
                  {language.country}
                </span>
              </div>
            </div>
            
            {/* Indicador de idioma selecionado */}
            {i18n.language === language.code && (
              <Check className="h-4 w-4 text-primary ml-2 flex-shrink-0" />
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

// Componente de fallback para loading
const LanguageSelectorFallback = () => {
  const defaultLanguage = getLanguageByCode('en') || languages[0];
  
  return (
    <Button 
      variant="ghost" 
      size="sm" 
      className="gap-2 h-9 px-2 sm:px-3"
      disabled
    >
      <span className="text-lg sm:text-xl leading-none" role="img" aria-label={defaultLanguage.name}>
        {defaultLanguage.flag}
      </span>
      <span className="hidden sm:inline text-xs font-medium">
        {defaultLanguage.code.toUpperCase()}
      </span>
    </Button>
  );
};

// Componente principal com Suspense
const LanguageSelector = () => {
  return (
    <Suspense fallback={<LanguageSelectorFallback />}>
      <LanguageSelectorComponent />
    </Suspense>
  );
};

export default LanguageSelector;