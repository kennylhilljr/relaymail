import { z } from 'zod';

export const AddressSchema = z.object({ name: z.string(), email: z.email() });
export type Address = z.infer<typeof AddressSchema>;
