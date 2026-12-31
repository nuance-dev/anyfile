USE Shop;
GO

/* Moves old orders to the archive, a few at a time */
CREATE OR ALTER PROCEDURE dbo.ArchiveOrders
    @Before    date,
    @BatchSize int = 5000
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Moved int = 1, @Total int = 0;

    WHILE @Moved > 0
    BEGIN
        BEGIN TRY
            BEGIN TRANSACTION;

            DELETE TOP (@BatchSize) o
            OUTPUT deleted.OrderID, deleted.CustomerID, deleted.OrderedAt, SYSUTCDATETIME()
              INTO archive.Orders (OrderID, CustomerID, OrderedAt, ArchivedAt)
            FROM dbo.Orders AS o WITH (ROWLOCK, READPAST)
            WHERE o.OrderedAt < @Before;

            SET @Moved = @@ROWCOUNT;
            SET @Total += @Moved;
            COMMIT;
        END TRY
        BEGIN CATCH
            IF @@TRANCOUNT > 0 ROLLBACK;
            THROW;
        END CATCH;
    END;

    PRINT CONCAT(@Total, N' orders archived');
END;
GO

EXEC dbo.ArchiveOrders @Before = '2022-01-01';
GO
