import { useFreshModels } from '../ai/models';
import { CloudSection } from './cloud-section';
import { OllamaSection } from './ollama-section';

export function ModelsPage() {
  useFreshModels();
  return (
    <>
      <OllamaSection />
      <CloudSection />
    </>
  );
}
