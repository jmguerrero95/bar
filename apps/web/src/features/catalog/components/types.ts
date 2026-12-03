export interface Product {
  id: string;
  name: string;
  priceCop: number;
  trackInventory: boolean;
  stock: number;
  minStock: number;
  sendToKds: boolean;
  isActive: boolean;
  categoryId: string;
}

export interface Category {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  products: Product[];
}
