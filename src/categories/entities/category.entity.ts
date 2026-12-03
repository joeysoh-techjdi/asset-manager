import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('categories')
export class Category {
  /**
   * Short code for the category, 2–10 uppercase letters or digits. Cannot be changed after it is created.
   * @example 'LAP'
   */
  @PrimaryColumn({ type: 'varchar', length: 10 })
  code: string;

  /**
   * Display name of the category.
   * @example 'Laptop'
   */
  @Column({ type: 'varchar', length: 50, unique: true })
  name: string;
}
