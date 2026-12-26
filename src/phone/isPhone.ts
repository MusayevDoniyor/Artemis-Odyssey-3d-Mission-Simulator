/** Phones have a finger as their main pointer and a short side under 600 points. Tablets, touch laptops and small windows on a computer are not phones. */
export const isPhone = (fingers: boolean, width: number, height: number): boolean => fingers && Math.min(width, height) < 600;
