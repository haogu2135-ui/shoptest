package com.example.shop.repository;

import com.example.shop.entity.InventoryStockLedger;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

@Repository
public interface InventoryStockLedgerRepository
        extends JpaRepository<InventoryStockLedger, Long>, JpaSpecificationExecutor<InventoryStockLedger> {
    Page<InventoryStockLedger> findByProductIdOrderByCreatedAtDescIdDesc(Long productId, Pageable pageable);
}
