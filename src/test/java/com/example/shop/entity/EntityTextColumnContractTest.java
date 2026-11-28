package com.example.shop.entity;

import org.junit.jupiter.api.Test;

import javax.persistence.Column;
import java.lang.reflect.Field;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

class EntityTextColumnContractTest {

    @Test
    void mysqlTextColumnsDeclareTextColumnDefinitionForHibernateValidate() throws Exception {
        assertTextColumn(Category.class, "description");
        assertTextColumn(User.class, "address");
        assertTextColumn(Notification.class, "message");
        assertTextColumn(UserAddress.class, "address");
    }

    private void assertTextColumn(Class<?> entityClass, String fieldName) throws Exception {
        Field field = entityClass.getDeclaredField(fieldName);
        Column column = field.getAnnotation(Column.class);
        assertNotNull(column, entityClass.getSimpleName() + "." + fieldName + " must declare @Column(columnDefinition = \"TEXT\")");
        assertEquals("TEXT", column.columnDefinition(),
                entityClass.getSimpleName() + "." + fieldName + " must match Flyway TEXT column type");
    }
}
