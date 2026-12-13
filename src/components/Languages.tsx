import React from 'react';
import { useDetectLanguage } from '../hooks/useDetectLanguage';

const Languages = () => {
  const language = useDetectLanguage();

  return (
    <div className="fixed bottom-2 right-2 text-sm bg-gray-800 text-white px-3 py-1 rounded shadow-lg z-50">
      {language.name} {language.flag}
    </div>
  );
};

export default Languages;
