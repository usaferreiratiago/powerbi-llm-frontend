import i18n, { type Callback, type InitOptions, type TFunction } from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import {
  getStoredLanguage,
  setStoredLanguage,
  LANGUAGE_COOKIE_NAME,
} from './languages';

const isBrowser = typeof window !== 'undefined';

const resources = {
  en: {
    translation: {
      'Sign in — Ledger': 'Sign in — Ledger',
      'Sign in to govern your Power BI semantic models, measures and glossary.':
        'Sign in to govern your Power BI semantic models, measures and glossary.',
      'Semantic governance and LLM-ready context for Power BI.':
        'Semantic governance and LLM-ready context for Power BI.',
      'Approval workflow — editing a measure revokes its approval':
        'Approval workflow — editing a measure revokes its approval',
      'LLM context built from approved measures and glossary only':
        'LLM context built from approved measures and glossary only',
      'Multi-tenant, role-based, fully audited':
        'Multi-tenant, role-based, fully audited',
      'EN (US)': 'EN (US)',
      'PT (BR)': 'PT (BR)',
      ES: 'ES',
      FR: 'FR',
      DE: 'DE',
      IT: 'IT',
      'English (United States)': 'English (United States)',
      'English (US)': 'English (US)',
      'Portuguese (Brazil)': 'Portuguese (Brazil)',
      'Português (Brasil)': 'Português (Brasil)',
      Spanish: 'Spanish',
      Español: 'Español',
      French: 'French',
      Français: 'Français',
      German: 'German',
      Deutsch: 'Deutsch',
      Italian: 'Italian',
      Italiano: 'Italiano',
      'Select language': 'Select language',
      'Available languages': 'Available languages',
      'Language set to': 'Language set to',
      Language: 'Language',
      'Semantic governance': 'Semantic governance',
      'One trusted definition for every number your AI quotes.':
        'One trusted definition for every number your AI quotes.',
      "Curate Power BI measures, approve them, and hand your LLM only what's been signed off.":
        "Curate Power BI measures, approve them, and hand your LLM only what's been signed off.",
      'Sign in': 'Sign in',
      'Create workspace': 'Create workspace',
      Welcome: 'Welcome',
      'Sign in to your organization.': 'Sign in to your organization.',
      Email: 'Email',
      Password: 'Password',
      'Forgot password?': 'Forgot password?',
      'Or continue with': 'Or continue with',
      'Continue with Microsoft SSO': 'Continue with Microsoft SSO',
      'Start a workspace': 'Start a workspace',
      "You'll be the owner of a new organization.":
        "You'll be the owner of a new organization.",
      'Your name': 'Your name',
      Organization: 'Organization',
      'At least 10 characters': 'At least 10 characters',
      'Forgot password': 'Forgot password',
      'Enter your account email and we will send a password reset link.':
        'Enter your account email and we will send a password reset link.',
      'If an account exists for that email address, a password reset link has been sent.':
        'If an account exists for that email address, a password reset link has been sent.',
      'Back to sign in': 'Back to sign in',
      'Send reset link': 'Send reset link',
      'Reset password': 'Reset password',
      'Choose a new password for your account.':
        'Choose a new password for your account.',
      'New password': 'New password',
      'Confirm new password': 'Confirm new password',
      'Update password': 'Update password',
      'Passwords do not match.': 'Passwords do not match.',
      "Your account isn't in any organization yet.":
        "Your account isn't in any organization yet.",
      'Unable to complete Microsoft sign-in.':
        'Unable to complete Microsoft sign-in.',
      'Workspace created': 'Workspace created',
      'Request completed successfully.': 'Request completed successfully.',
      'Microsoft SSO initialization failed':
        'Microsoft SSO initialization failed',
      'Microsoft authorization URL was not returned.':
        'Microsoft authorization URL was not returned.',
        "Unable to connect to the server. Check your network connection and API URL.": "Unable to connect to the server. Check your network connection and API URL.",
    "Request failed.": "Request failed.",
    "Request failed with status {{status}}.": "Request failed with status {{status}}.",
    "Authentication failed. Missing or expired access token. Please sign in again.": "Authentication failed. Missing or expired access token. Please sign in again.",
    "You do not have permission to view AI settings for this organization.": "You do not have permission to view AI settings for this organization.",
    "Organization was not found.": "Organization was not found.",
    "An unexpected error occurred while loading AI settings.": "An unexpected error occurred while loading AI settings.",
    "Please select or enter a model.": "Please select or enter a model.",
    "Model name must be at most {{max}} characters.": "Model name must be at most {{max}} characters.",
    "API key must be at most {{max}} characters.": "API key must be at most {{max}} characters.",
    "Base URL must be at most {{max}} characters.": "Base URL must be at most {{max}} characters.",
    "System prompt must be at most {{max}} characters.": "System prompt must be at most {{max}} characters.",
    "Temperature must be a number between 0 and 2.": "Temperature must be a number between 0 and 2.",
    "Max tokens must be an integer between 1 and 128000.": "Max tokens must be an integer between 1 and 128000.",
    "{{provider}} configuration saved.": "{{provider}} configuration saved.",
    "Administrator access is required to save AI provider settings.": "Administrator access is required to save AI provider settings.",
    "An unexpected error occurred while saving AI configuration.": "An unexpected error occurred while saving AI configuration.",
    "{{provider}} configuration removed.": "{{provider}} configuration removed.",
    "Unable to remove AI provider configuration.": "Unable to remove AI provider configuration.",
    "Please enter a prompt to test.": "Please enter a prompt to test.",
    "Prompt must be at most {{max}} characters.": "Prompt must be at most {{max}} characters.",
    "An unexpected error occurred during AI generation.": "An unexpected error occurred during AI generation.",
    "AI Providers & Models": "AI Providers & Models",
    "Org": "Org",
    "Configure Claude, Gemini, OpenAI, and DeepSeek models and organization-scoped encrypted API keys without editing .env.": "Configure Claude, Gemini, OpenAI, and DeepSeek models and organization-scoped encrypted API keys without editing .env.",
    "Active": "Active",
    "Loading AI provider configurations...": "Loading AI provider configurations...",
    "Try again": "Try again",
    "Select AI provider": "Select AI provider",
    "Key saved ({{masked}})": "Key saved ({{masked}})",
    "Using .env fallback": "Using .env fallback",
    "No API key saved": "No API key saved",
    "Administrator or owner access is required to modify AI provider models and API keys for this organization.": "Administrator or owner access is required to modify AI provider models and API keys for this organization.",
    "{{provider}} Configuration": "{{provider}} Configuration",
    "API keys are encrypted at rest per organization. Leave API key blank to keep the existing saved key.": "API keys are encrypted at rest per organization. Leave API key blank to keep the existing saved key.",
    "Set as active organization default": "Set as active organization default",
    "Model *": "Model *",
    "Choose from preset models": "Choose from preset models",
    "Enter custom model ID": "Enter custom model ID",
    "e.g. claude-sonnet-4-5, gemini-2.5-pro, gpt-4.1": "e.g. claude-sonnet-4-5, gemini-2.5-pro, gpt-4.1",
    "Recommended": "Recommended",
    "API Key": "API Key",
    "Saved": "Saved",
    "Enter a new key to replace saved key": "Enter a new key to replace saved key",
    "Paste {{provider}} API key": "Paste {{provider}} API key",
    "Custom Endpoint / Base URL (Optional)": "Custom Endpoint / Base URL (Optional)",
    "Optional endpoint URL override": "Optional endpoint URL override",
    "Temperature (0 – 2)": "Temperature (0 – 2)",
    "Max Tokens": "Max Tokens",
    "Default System Prompt (Optional)": "Default System Prompt (Optional)",
    "Optional instructions applied to requests for this provider.": "Optional instructions applied to requests for this provider.",
    "Removing...": "Removing...",
    "Remove configuration": "Remove configuration",
    "Saving...": "Saving...",
    "Save AI configuration": "Save AI configuration",
    "Test Prompt Generation": "Test Prompt Generation",
    "Sends a test prompt for organization {{orgId}} using {{provider}} and model {{model}}.": "Sends a test prompt for organization {{orgId}} using {{provider}} and model {{model}}.",
    "Prompt": "Prompt",
    "Ask a question or test DAX / SQL / semantic model generation...": "Ask a question or test DAX / SQL / semantic model generation...",
    "Generating...": "Generating...",
    "Run test prompt": "Run test prompt",
    "Response from {{provider}} ({{model}})": "Response from {{provider}} ({{model}})",
    },
  },
  es: {
    translation: {
      'Sign in — Ledger': 'Iniciar sesión — Ledger',
      'Sign in to govern your Power BI semantic models, measures and glossary.':
        'Inicia sesión para gestionar tus modelos semánticos, medidas y glosario de Power BI.',
      'Semantic governance and LLM-ready context for Power BI.':
        'Gobernanza semántica y contexto preparado para LLM en Power BI.',
      'Approval workflow — editing a measure revokes its approval':
        'Flujo de aprobación: editar una medida revoca su aprobación',
      'LLM context built from approved measures and glossary only':
        'Contexto para LLM basado únicamente en medidas y términos del glosario aprobados',
      'Multi-tenant, role-based, fully audited':
        'Multiinquilino, basado en roles y completamente auditado',
      'EN (US)': 'EN (EE. UU.)',
      'PT (BR)': 'PT (BR)',
      ES: 'ES',
      FR: 'FR',
      DE: 'DE',
      IT: 'IT',
      'English (United States)': 'Inglés (Estados Unidos)',
      'English (US)': 'Inglés (EE. UU.)',
      'Portuguese (Brazil)': 'Portugués (Brasil)',
      'Português (Brasil)': 'Portugués (Brasil)',
      Spanish: 'Español',
      Español: 'Español',
      French: 'Francés',
      Français: 'Francés',
      German: 'Alemán',
      Deutsch: 'Alemán',
      Italian: 'Italiano',
      Italiano: 'Italiano',
      'Select language': 'Seleccionar idioma',
      'Available languages': 'Idiomas disponibles',
      'Language set to': 'Idioma cambiado a',
      Language: 'Idioma',
      'Semantic governance': 'Gobernanza semántica',
      'One trusted definition for every number your AI quotes.':
        'Una definición confiable para cada cifra que cita tu IA.',
      "Curate Power BI measures, approve them, and hand your LLM only what's been signed off.":
        'Organiza y aprueba las medidas de Power BI, y proporciona a tu LLM únicamente el contenido autorizado.',
      'Sign in': 'Iniciar sesión',
      'Create workspace': 'Crear espacio de trabajo',
      Welcome: 'Bienvenido',
      'Sign in to your organization.': 'Inicia sesión en tu organización.',
      Email: 'Correo electrónico',
      Password: 'Contraseña',
      'Forgot password?': '¿Olvidaste tu contraseña?',
      'Or continue with': 'O continúa con',
      'Continue with Microsoft SSO': 'Continuar con Microsoft SSO',
      'Start a workspace': 'Crear un espacio de trabajo',
      "You'll be the owner of a new organization.":
        'Serás el propietario de una nueva organización.',
      'Your name': 'Tu nombre',
      Organization: 'Organización',
      'At least 10 characters': 'Al menos 10 caracteres',
      'Forgot password': 'Recuperar contraseña',
      'Enter your account email and we will send a password reset link.':
        'Introduce el correo electrónico de tu cuenta y te enviaremos un enlace para restablecer tu contraseña.',
      'If an account exists for that email address, a password reset link has been sent.':
        'Si existe una cuenta con esa dirección de correo electrónico, se ha enviado un enlace para restablecer la contraseña.',
      'Back to sign in': 'Volver al inicio de sesión',
      'Send reset link': 'Enviar enlace de restablecimiento',
      'Reset password': 'Restablecer contraseña',
      'Choose a new password for your account.':
        'Elige una nueva contraseña para tu cuenta.',
      'New password': 'Nueva contraseña',
      'Confirm new password': 'Confirmar nueva contraseña',
      'Update password': 'Actualizar contraseña',
      'Passwords do not match.': 'Las contraseñas no coinciden.',
      "Your account isn't in any organization yet.":
        'Tu cuenta todavía no pertenece a ninguna organización.',
      'Unable to complete Microsoft sign-in.':
        'No se pudo completar el inicio de sesión con Microsoft.',
      'Workspace created': 'Espacio de trabajo creado',
      'Request completed successfully.':
        'La solicitud se ha completado correctamente.',
      'Microsoft SSO initialization failed':
        'Error al inicializar Microsoft SSO',
      'Microsoft authorization URL was not returned.':
        'No se recibió la URL de autorización de Microsoft.',
        "Unable to connect to the server. Check your network connection and API URL.": "No se pudo conectar con el servidor. Comprueba tu conexión de red y la URL de la API.",
  "Request failed.": "La solicitud ha fallado.",
  "Request failed with status {{status}}.": "La solicitud ha fallado con el código de estado {{status}}.",
  "Authentication failed. Missing or expired access token. Please sign in again.": "Error de autenticación. Falta el token de acceso o ha caducado. Inicia sesión de nuevo.",
  "You do not have permission to view AI settings for this organization.": "No tienes permiso para ver la configuración de IA de esta organización.",
  "Organization was not found.": "No se encontró la organización.",
  "An unexpected error occurred while loading AI settings.": "Se produjo un error inesperado al cargar la configuración de IA.",
  "Please select or enter a model.": "Selecciona o introduce un modelo.",
  "Model name must be at most {{max}} characters.": "El nombre del modelo debe tener como máximo {{max}} caracteres.",
  "API key must be at most {{max}} characters.": "La clave de API debe tener como máximo {{max}} caracteres.",
  "Base URL must be at most {{max}} characters.": "La URL base debe tener como máximo {{max}} caracteres.",
  "System prompt must be at most {{max}} characters.": "El prompt del sistema debe tener como máximo {{max}} caracteres.",
  "Temperature must be a number between 0 and 2.": "La temperatura debe ser un número entre 0 y 2.",
  "Max tokens must be an integer between 1 and 128000.": "El número máximo de tokens debe ser un número entero entre 1 y 128000.",
  "{{provider}} configuration saved.": "Configuración de {{provider}} guardada.",
  "Administrator access is required to save AI provider settings.": "Se requieren permisos de administrador para guardar la configuración de los proveedores de IA.",
  "An unexpected error occurred while saving AI configuration.": "Se produjo un error inesperado al guardar la configuración de IA.",
  "{{provider}} configuration removed.": "Configuración de {{provider}} eliminada.",
  "Unable to remove AI provider configuration.": "No se pudo eliminar la configuración del proveedor de IA.",
  "Please enter a prompt to test.": "Introduce un prompt para realizar la prueba.",
  "Prompt must be at most {{max}} characters.": "El prompt debe tener como máximo {{max}} caracteres.",
  "An unexpected error occurred during AI generation.": "Se produjo un error inesperado durante la generación de IA.",
  "AI Providers & Models": "Proveedores y modelos de IA",
  "Org": "Organización",
  "Configure Claude, Gemini, OpenAI, and DeepSeek models and organization-scoped encrypted API keys without editing .env.": "Configura los modelos de Claude, Gemini, OpenAI y DeepSeek, así como las claves de API cifradas por organización, sin modificar el archivo .env.",
  "Active": "Activo",
  "Loading AI provider configurations...": "Cargando las configuraciones de los proveedores de IA...",
  "Try again": "Intentar de nuevo",
  "Select AI provider": "Seleccionar proveedor de IA",
  "Key saved ({{masked}})": "Clave guardada ({{masked}})",
  "Using .env fallback": "Utilizando la configuración alternativa de .env",
  "No API key saved": "No hay ninguna clave de API guardada",
  "Administrator or owner access is required to modify AI provider models and API keys for this organization.": "Se requieren permisos de administrador o propietario para modificar los modelos y las claves de API de los proveedores de IA de esta organización.",
  "{{provider}} Configuration": "Configuración de {{provider}}",
  "API keys are encrypted at rest per organization. Leave API key blank to keep the existing saved key.": "Las claves de API se cifran cuando se almacenan y se mantienen separadas por organización. Deja el campo de clave de API vacío para conservar la clave guardada actualmente.",
  "Set as active organization default": "Establecer como configuración predeterminada activa de la organización",
  "Model *": "Modelo *",
  "Choose from preset models": "Elegir entre los modelos predefinidos",
  "Enter custom model ID": "Introducir un ID de modelo personalizado",
  "e.g. claude-sonnet-4-5, gemini-2.5-pro, gpt-4.1": "p. ej., claude-sonnet-4-5, gemini-2.5-pro, gpt-4.1",
  "Recommended": "Recomendado",
  "API Key": "Clave de API",
  "Saved": "Guardada",
  "Enter a new key to replace saved key": "Introduce una nueva clave para sustituir la clave guardada",
  "Paste {{provider}} API key": "Pega la clave de API de {{provider}}",
  "Custom Endpoint / Base URL (Optional)": "Endpoint personalizado / URL base (opcional)",
  "Optional endpoint URL override": "URL alternativa del endpoint (opcional)",
  "Temperature (0 – 2)": "Temperatura (0 – 2)",
  "Max Tokens": "Número máximo de tokens",
  "Default System Prompt (Optional)": "Prompt del sistema predeterminado (opcional)",
  "Optional instructions applied to requests for this provider.": "Instrucciones opcionales aplicadas a las solicitudes de este proveedor.",
  "Removing...": "Eliminando...",
  "Remove configuration": "Eliminar configuración",
  "Saving...": "Guardando...",
  "Save AI configuration": "Guardar configuración de IA",
  "Test Prompt Generation": "Probar la generación de respuestas",
  "Sends a test prompt for organization {{orgId}} using {{provider}} and model {{model}}.": "Envía un prompt de prueba para la organización {{orgId}} utilizando {{provider}} y el modelo {{model}}.",
  "Prompt": "Prompt",
  "Ask a question or test DAX / SQL / semantic model generation...": "Haz una pregunta o prueba la generación de DAX / SQL / modelos semánticos...",
  "Generating...": "Generando...",
  "Run test prompt": "Ejecutar prompt de prueba",
  "Response from {{provider}} ({{model}})": "Respuesta de {{provider}} ({{model}})",
        
    },
  },
  pt: {
    translation: {
      'Sign in — Ledger': 'Entrar — Ledger',
      'Sign in to govern your Power BI semantic models, measures and glossary.':
        'Entre para gerenciar seus modelos semânticos, medidas e glossário do Power BI.',
      'Semantic governance and LLM-ready context for Power BI.':
        'Governança semântica e contexto preparado para LLM no Power BI.',
      'Approval workflow — editing a measure revokes its approval':
        'Fluxo de aprovação — editar uma medida revoga sua aprovação',
      'LLM context built from approved measures and glossary only':
        'Contexto para LLM construído apenas com medidas e termos do glossário aprovados',
      'Multi-tenant, role-based, fully audited':
        'Multi-tenant, baseado em funções e totalmente auditado',
      'EN (US)': 'EN (EUA)',
      'PT (BR)': 'PT (BR)',
      ES: 'ES',
      FR: 'FR',
      DE: 'DE',
      IT: 'IT',
      'English (United States)': 'Inglês (Estados Unidos)',
      'English (US)': 'Inglês (EUA)',
      'Portuguese (Brazil)': 'Português (Brasil)',
      'Português (Brasil)': 'Português (Brasil)',
      Spanish: 'Espanhol',
      Español: 'Espanhol',
      French: 'Francês',
      Français: 'Francês',
      German: 'Alemão',
      Deutsch: 'Alemão',
      Italian: 'Italiano',
      Italiano: 'Italiano',
      'Select language': 'Selecionar idioma',
      'Available languages': 'Idiomas disponíveis',
      'Language set to': 'Idioma definido como',
      Language: 'Idioma',
      'Semantic governance': 'Governança semântica',
      'One trusted definition for every number your AI quotes.':
        'Uma definição confiável para cada número citado pela sua IA.',
      "Curate Power BI measures, approve them, and hand your LLM only what's been signed off.":
        'Organize e aprove medidas do Power BI e forneça ao seu LLM somente o conteúdo que foi aprovado.',
      'Sign in': 'Entrar',
      'Create workspace': 'Criar workspace',
      Welcome: 'Bem-vindo',
      'Sign in to your organization.': 'Entre na sua organização.',
      Email: 'E-mail',
      Password: 'Senha',
      'Forgot password?': 'Esqueceu sua senha?',
      'Or continue with': 'Ou continue com',
      'Continue with Microsoft SSO': 'Continuar com Microsoft SSO',
      'Start a workspace': 'Criar um workspace',
      "You'll be the owner of a new organization.":
        'Você será o proprietário de uma nova organização.',
      'Your name': 'Seu nome',
      Organization: 'Organização',
      'At least 10 characters': 'Pelo menos 10 caracteres',
      'Forgot password': 'Recuperar senha',
      'Enter your account email and we will send a password reset link.':
        'Informe o e-mail da sua conta e enviaremos um link para redefinir sua senha.',
      'If an account exists for that email address, a password reset link has been sent.':
        'Se existir uma conta com esse endereço de e-mail, um link para redefinir a senha foi enviado.',
      'Back to sign in': 'Voltar para o login',
      'Send reset link': 'Enviar link de redefinição',
      'Reset password': 'Redefinir senha',
      'Choose a new password for your account.':
        'Escolha uma nova senha para sua conta.',
      'New password': 'Nova senha',
      'Confirm new password': 'Confirme a nova senha',
      'Update password': 'Atualizar senha',
      'Passwords do not match.': 'As senhas não coincidem.',
      "Your account isn't in any organization yet.":
        'Sua conta ainda não pertence a nenhuma organização.',
      'Unable to complete Microsoft sign-in.':
        'Não foi possível concluir o login com a Microsoft.',
      'Workspace created': 'Workspace criado',
      'Request completed successfully.': 'Solicitação concluída com sucesso.',
      'Microsoft SSO initialization failed':
        'Falha ao inicializar o Microsoft SSO',
      'Microsoft authorization URL was not returned.':
        'A URL de autorização da Microsoft não foi retornada.',
    },
  },
  it: {
    translation: {
      'Sign in — Ledger': 'Accedi — Ledger',
      'Sign in to govern your Power BI semantic models, measures and glossary.':
        'Accedi per gestire i tuoi modelli semantici, le misure e il glossario di Power BI.',
      'Semantic governance and LLM-ready context for Power BI.':
        'Governance semantica e contesto pronto per LLM per Power BI.',
      'Approval workflow — editing a measure revokes its approval':
        "Flusso di approvazione: la modifica di una misura ne revoca l'approvazione",
      'LLM context built from approved measures and glossary only':
        'Contesto per LLM basato esclusivamente su misure e termini del glossario approvati',
      'Multi-tenant, role-based, fully audited':
        'Multi-tenant, basato sui ruoli e completamente verificabile',
      'EN (US)': 'EN (US)',
      'PT (BR)': 'PT (BR)',
      ES: 'ES',
      FR: 'FR',
      DE: 'DE',
      IT: 'IT',
      'English (United States)': 'Inglese (Stati Uniti)',
      'English (US)': 'Inglese (US)',
      'Portuguese (Brazil)': 'Portoghese (Brasile)',
      'Português (Brasil)': 'Portoghese (Brasile)',
      Spanish: 'Spagnolo',
      Español: 'Spagnolo',
      French: 'Francese',
      Français: 'Francese',
      German: 'Tedesco',
      Deutsch: 'Tedesco',
      Italian: 'Italiano',
      Italiano: 'Italiano',
      'Select language': 'Seleziona lingua',
      'Available languages': 'Lingue disponibili',
      'Language set to': 'Lingua impostata su',
      Language: 'Lingua',
      'Semantic governance': 'Governance semantica',
      'One trusted definition for every number your AI quotes.':
        'Una definizione affidabile per ogni numero citato dalla tua IA.',
      "Curate Power BI measures, approve them, and hand your LLM only what's been signed off.":
        'Organizza e approva le misure di Power BI e fornisci al tuo LLM solo i contenuti approvati.',
      'Sign in': 'Accedi',
      'Create workspace': 'Crea workspace',
      Welcome: 'Benvenuto',
      'Sign in to your organization.': 'Accedi alla tua organizzazione.',
      Email: 'Email',
      Password: 'Password',
      'Forgot password?': 'Password dimenticata?',
      'Or continue with': 'Oppure continua con',
      'Continue with Microsoft SSO': 'Continua con Microsoft SSO',
      'Start a workspace': 'Crea un workspace',
      "You'll be the owner of a new organization.":
        'Sarai il proprietario di una nuova organizzazione.',
      'Your name': 'Il tuo nome',
      Organization: 'Organizzazione',
      'At least 10 characters': 'Almeno 10 caratteri',
      'Forgot password': 'Password dimenticata',
      'Enter your account email and we will send a password reset link.':
        "Inserisci l'indirizzo email del tuo account e ti invieremo un link per reimpostare la password.",
      'If an account exists for that email address, a password reset link has been sent.':
        'Se esiste un account associato a questo indirizzo email, è stato inviato un link per reimpostare la password.',
      'Back to sign in': "Torna all'accesso",
      'Send reset link': 'Invia link di reimpostazione',
      'Reset password': 'Reimposta password',
      'Choose a new password for your account.':
        'Scegli una nuova password per il tuo account.',
      'New password': 'Nuova password',
      'Confirm new password': 'Conferma la nuova password',
      'Update password': 'Aggiorna password',
      'Passwords do not match.': 'Le password non corrispondono.',
      "Your account isn't in any organization yet.":
        'Il tuo account non appartiene ancora ad alcuna organizzazione.',
      'Unable to complete Microsoft sign-in.':
        "Impossibile completare l'accesso con Microsoft.",
      'Workspace created': 'Workspace creato',
      'Request completed successfully.':
        'Richiesta completata correttamente.',
      'Microsoft SSO initialization failed':
        'Inizializzazione di Microsoft SSO non riuscita',
      'Microsoft authorization URL was not returned.':
        "L'URL di autorizzazione Microsoft non è stato restituito.",
    },
  },
  fr: {
    translation: {
      'Sign in — Ledger': 'Connexion — Ledger',
      'Sign in to govern your Power BI semantic models, measures and glossary.':
        'Connectez-vous pour gérer vos modèles sémantiques, vos mesures et votre glossaire Power BI.',
      'Semantic governance and LLM-ready context for Power BI.':
        'Gouvernance sémantique et contexte prêt pour les LLM dans Power BI.',
      'Approval workflow — editing a measure revokes its approval':
        'Flux d’approbation — la modification d’une mesure annule son approbation',
      'LLM context built from approved measures and glossary only':
        'Contexte LLM basé uniquement sur les mesures et les termes du glossaire approuvés',
      'Multi-tenant, role-based, fully audited':
        'Multi-tenant, basé sur les rôles et entièrement audité',
      'EN (US)': 'EN (US)',
      'PT (BR)': 'PT (BR)',
      ES: 'ES',
      FR: 'FR',
      DE: 'DE',
      IT: 'IT',
      'English (United States)': 'Anglais (États-Unis)',
      'English (US)': 'Anglais (États-Unis)',
      'Portuguese (Brazil)': 'Portugais (Brésil)',
      'Português (Brasil)': 'Portugais (Brésil)',
      Spanish: 'Espagnol',
      Español: 'Espagnol',
      French: 'Français',
      Français: 'Français',
      German: 'Allemand',
      Deutsch: 'Allemand',
      Italian: 'Italien',
      Italiano: 'Italien',
      'Select language': 'Sélectionner une langue',
      'Available languages': 'Langues disponibles',
      'Language set to': 'Langue définie sur',
      Language: 'Langue',
      'Semantic governance': 'Gouvernance sémantique',
      'One trusted definition for every number your AI quotes.':
        'Une définition fiable pour chaque chiffre cité par votre IA.',
      "Curate Power BI measures, approve them, and hand your LLM only what's been signed off.":
        'Organisez et approuvez les mesures Power BI, puis fournissez à votre LLM uniquement le contenu validé.',
      'Sign in': 'Se connecter',
      'Create workspace': 'Créer un espace de travail',
      Welcome: 'Bienvenue',
      'Sign in to your organization.': 'Connectez-vous à votre organisation.',
      Email: 'Adresse e-mail',
      Password: 'Mot de passe',
      'Forgot password?': 'Mot de passe oublié ?',
      'Or continue with': 'Ou continuer avec',
      'Continue with Microsoft SSO': 'Continuer avec Microsoft SSO',
      'Start a workspace': 'Créer un espace de travail',
      "You'll be the owner of a new organization.":
        "Vous serez propriétaire d'une nouvelle organisation.",
      'Your name': 'Votre nom',
      Organization: 'Organisation',
      'At least 10 characters': 'Au moins 10 caractères',
      'Forgot password': 'Mot de passe oublié',
      'Enter your account email and we will send a password reset link.':
        "Saisissez l'adresse e-mail de votre compte et nous vous enverrons un lien de réinitialisation du mot de passe.",
      'If an account exists for that email address, a password reset link has been sent.':
        'Si un compte associé à cette adresse e-mail existe, un lien de réinitialisation du mot de passe a été envoyé.',
      'Back to sign in': 'Retour à la connexion',
      'Send reset link': 'Envoyer le lien de réinitialisation',
      'Reset password': 'Réinitialiser le mot de passe',
      'Choose a new password for your account.':
        'Choisissez un nouveau mot de passe pour votre compte.',
      'New password': 'Nouveau mot de passe',
      'Confirm new password': 'Confirmer le nouveau mot de passe',
      'Update password': 'Mettre à jour le mot de passe',
      'Passwords do not match.': 'Les mots de passe ne correspondent pas.',
      "Your account isn't in any organization yet.":
        "Votre compte n'appartient encore à aucune organisation.",
      'Unable to complete Microsoft sign-in.':
        'Impossible de terminer la connexion avec Microsoft.',
      'Workspace created': 'Espace de travail créé',
      'Request completed successfully.':
        'La demande a été effectuée avec succès.',
      'Microsoft SSO initialization failed':
        "Échec de l'initialisation de Microsoft SSO",
      'Microsoft authorization URL was not returned.':
        "L'URL d'autorisation Microsoft n'a pas été renvoyée.",
    },
  },
  de: {
    translation: {
      'Sign in — Ledger': 'Anmelden — Ledger',
      'Sign in to govern your Power BI semantic models, measures and glossary.':
        'Melden Sie sich an, um Ihre Power BI-Semantikmodelle, Kennzahlen und Ihr Glossar zu verwalten.',
      'Semantic governance and LLM-ready context for Power BI.':
        'Semantische Governance und LLM-fähiger Kontext für Power BI.',
      'Approval workflow — editing a measure revokes its approval':
        'Genehmigungsworkflow — beim Bearbeiten einer Kennzahl wird ihre Genehmigung widerrufen',
      'LLM context built from approved measures and glossary only':
        'LLM-Kontext, der ausschließlich auf genehmigten Kennzahlen und Glossarbegriffen basiert',
      'Multi-tenant, role-based, fully audited':
        'Mandantenfähig, rollenbasiert und vollständig revisionssicher',
      'EN (US)': 'EN (USA)',
      'PT (BR)': 'PT (BR)',
      ES: 'ES',
      FR: 'FR',
      DE: 'DE',
      IT: 'IT',
      'English (United States)': 'Englisch (Vereinigte Staaten)',
      'English (US)': 'Englisch (USA)',
      'Portuguese (Brazil)': 'Portugiesisch (Brasilien)',
      'Português (Brasil)': 'Portugiesisch (Brasilien)',
      Spanish: 'Spanisch',
      Español: 'Spanisch',
      French: 'Französisch',
      Français: 'Französisch',
      German: 'Deutsch',
      Deutsch: 'Deutsch',
      Italian: 'Italienisch',
      Italiano: 'Italienisch',
      'Select language': 'Sprache auswählen',
      'Available languages': 'Verfügbare Sprachen',
      'Language set to': 'Sprache geändert zu',
      Language: 'Sprache',
      'Semantic governance': 'Semantische Governance',
      'One trusted definition for every number your AI quotes.':
        'Eine verlässliche Definition für jede Zahl, die Ihre KI nennt.',
      "Curate Power BI measures, approve them, and hand your LLM only what's been signed off.":
        'Verwalten und genehmigen Sie Power BI-Kennzahlen und stellen Sie Ihrem LLM ausschließlich freigegebene Inhalte zur Verfügung.',
      'Sign in': 'Anmelden',
      'Create workspace': 'Arbeitsbereich erstellen',
      Welcome: 'Willkommen',
      'Sign in to your organization.':
        'Melden Sie sich bei Ihrer Organisation an.',
      Email: 'E-Mail',
      Password: 'Passwort',
      'Forgot password?': 'Passwort vergessen?',
      'Or continue with': 'Oder fortfahren mit',
      'Continue with Microsoft SSO': 'Mit Microsoft SSO fortfahren',
      'Start a workspace': 'Arbeitsbereich starten',
      "You'll be the owner of a new organization.":
        'Sie werden Eigentümer einer neuen Organisation sein.',
      'Your name': 'Ihr Name',
      Organization: 'Organisation',
      'At least 10 characters': 'Mindestens 10 Zeichen',
      'Forgot password': 'Passwort vergessen',
      'Enter your account email and we will send a password reset link.':
        'Geben Sie die E-Mail-Adresse Ihres Kontos ein. Wir senden Ihnen einen Link zum Zurücksetzen Ihres Passworts.',
      'If an account exists for that email address, a password reset link has been sent.':
        'Falls ein Konto mit dieser E-Mail-Adresse existiert, wurde ein Link zum Zurücksetzen des Passworts gesendet.',
      'Back to sign in': 'Zurück zur Anmeldung',
      'Send reset link': 'Link zum Zurücksetzen senden',
      'Reset password': 'Passwort zurücksetzen',
      'Choose a new password for your account.':
        'Wählen Sie ein neues Passwort für Ihr Konto.',
      'New password': 'Neues Passwort',
      'Confirm new password': 'Neues Passwort bestätigen',
      'Update password': 'Passwort aktualisieren',
      'Passwords do not match.': 'Die Passwörter stimmen nicht überein.',
      "Your account isn't in any organization yet.":
        'Ihr Konto gehört noch keiner Organisation an.',
      'Unable to complete Microsoft sign-in.':
        'Die Anmeldung mit Microsoft konnte nicht abgeschlossen werden.',
      'Workspace created': 'Arbeitsbereich erstellt',
      'Request completed successfully.':
        'Die Anfrage wurde erfolgreich abgeschlossen.',
      'Microsoft SSO initialization failed':
        'Die Initialisierung von Microsoft SSO ist fehlgeschlagen',
      'Microsoft authorization URL was not returned.':
        'Es wurde keine Microsoft-Autorisierungs-URL zurückgegeben.',
    },
  },
} as const;

const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur']);
const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

function normalizeLanguageCode(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') {
    return 'en';
  }
  const normalized = raw.trim();
  if (!normalized) {
    return 'en';
  }
  const base = normalized.toLowerCase().split('-')[0];
  return base in resources ? base : 'en';
}

function readLanguageCookie(): string | null {
  if (!isBrowser || typeof document === 'undefined') {
    return null;
  }
  const prefix = `${encodeURIComponent(LANGUAGE_COOKIE_NAME)}=`;
  const cookies = document.cookie ? document.cookie.split('; ') : [];
  for (const cookie of cookies) {
    if (cookie.startsWith(prefix)) {
      const value = decodeURIComponent(cookie.slice(prefix.length)).trim();
      return value || null;
    }
  }
  return null;
}

function writeLanguageCookie(langCode: string): void {
  if (!isBrowser || typeof document === 'undefined') {
    return;
  }
  const normalized = normalizeLanguageCode(langCode);
  const secureFlag = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${encodeURIComponent(LANGUAGE_COOKIE_NAME)}=${encodeURIComponent(
    normalized,
  )}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureFlag}`;
}

function resolveInitialLanguage(): string {
  const cookieLang = readLanguageCookie();
  if (cookieLang) {
    return normalizeLanguageCode(cookieLang);
  }
  const stored = getStoredLanguage?.();
  if (typeof stored === 'string' && stored.trim()) {
    return normalizeLanguageCode(stored);
  }
  return 'en';
}

const savedLanguage = resolveInitialLanguage();

function applyDocumentDirection(langCode: string): void {
  if (!isBrowser) {
    return;
  }
  const baseLang = langCode.toLowerCase().split('-')[0];
  document.documentElement.lang = baseLang || 'en';
  document.documentElement.dir = RTL_LANGUAGES.has(baseLang) ? 'rtl' : 'ltr';
}

const baseOptions: InitOptions = {
  resources,
  fallbackLng: 'en',
  supportedLngs: Object.keys(resources),
  load: 'languageOnly',
  interpolation: {
    escapeValue: false,
  },
  react: {
    useSuspense: false,
  },
  saveMissing: false,
  missingKeyHandler: (
    lngs: readonly string[],
    ns: string,
    key: string,
    _fallbackValue: string,
    _updateMissing: boolean,
    _options: unknown,
  ): void => {
    if (import.meta.env.DEV) {
      console.warn(
        `[i18n] Missing translation key "${key}" in namespace "${ns}" for languages: ${lngs.join(', ')}`,
      );
    }
  },
  ns: ['translation'],
  defaultNS: 'translation',
};

if (isBrowser) {
  writeLanguageCookie(savedLanguage);
  setStoredLanguage?.(savedLanguage);

  const detectionOptions = {
    order: ['cookie', 'localStorage', 'navigator', 'htmlTag'],
    lookupCookie: LANGUAGE_COOKIE_NAME,
    lookupLocalStorage: LANGUAGE_COOKIE_NAME,
    caches: ['cookie', 'localStorage'],
    cookieMinutes: 365 * 24 * 60,
    cookiePath: '/',
    cookieSecure: window.location.protocol === 'https:',
    cookieOptions: {
      path: '/',
      sameSite: 'lax' as const,
      secure: window.location.protocol === 'https:',
    },
  };

  void i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      ...baseOptions,
      lng: savedLanguage,
      detection: detectionOptions,
    });

  const originalChangeLanguage = i18n.changeLanguage.bind(i18n);

  i18n.changeLanguage = async function (
    lng?: string,
    callback?: Callback,
  ): Promise<TFunction<'translation', undefined>> {
    const targetLang = normalizeLanguageCode(lng);
    try {
      writeLanguageCookie(targetLang);
      setStoredLanguage?.(targetLang);
      const t = await originalChangeLanguage(targetLang, callback);
      applyDocumentDirection(targetLang);
      return t as TFunction<'translation', undefined>;
    } catch (error) {
      console.error('[i18n] Error changing language:', error);
      if (callback) {
        callback(error, i18n.getFixedT(targetLang, 'translation'));
      }
      throw error;
    }
  };

  applyDocumentDirection(savedLanguage);

  if (import.meta.env.DEV) {
    console.log('[i18n] Initialized with language:', savedLanguage);
    console.log('[i18n] Available languages:', Object.keys(resources));
  }
} else {
  void i18n.use(initReactI18next).init({
    ...baseOptions,
    lng: 'en',
  });
}

export const changeLanguageAndPersist = async (
  langCode: string,
): Promise<void> => {
  if (!isBrowser) {
    console.warn('[i18n] Cannot change language in server environment');
    return;
  }

  try {
    const normalizedLang = normalizeLanguageCode(langCode);
    writeLanguageCookie(normalizedLang);
    setStoredLanguage?.(normalizedLang);
    await i18n.changeLanguage(normalizedLang);
    applyDocumentDirection(normalizedLang);
  } catch (error) {
    console.error('[i18n] Failed to change language:', error);
    throw error;
  }
};

export const changeLanguage = changeLanguageAndPersist;

export const getCurrentLanguage = (): string => {
  if (!isBrowser) {
    return 'en';
  }
  return (
    readLanguageCookie() ||
    i18n.resolvedLanguage ||
    i18n.language ||
    savedLanguage ||
    'en'
  );
};

export const isRTL = (): boolean => {
  if (!isBrowser) {
    return false;
  }
  const baseLang = getCurrentLanguage().toLowerCase().split('-')[0];
  return RTL_LANGUAGES.has(baseLang);
};

export default i18n;

/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */
