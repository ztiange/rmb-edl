-- rmb-edl 生产数据库初始化脚本（MySQL 8）
-- 由 Hibernate 7.4.14 按 MySQL 方言对完整实体映射（平台工作流 + 领域 + 助手令牌）建表后导出。
-- 生成方式：web 通道以 db.ddl=create 连空库建表，mysqldump --no-data 导出，再补生产唯一约束。
-- 生产运行时 db.ddl=validate（application-prod.properties），本脚本是表结构的唯一来源。
-- 重新生成见 deploy/README.md。外键按字母序导出，故整体禁用外键检查后建表。

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `Token_decisionMergePoints` (
  `Token_ID` bigint NOT NULL,
  `decisionMergePoints` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  KEY `FKe5p1tvrs2g872jdy86sp5wu6p` (`Token_ID`),
  CONSTRAINT `FKe5p1tvrs2g872jdy86sp5wu6p` FOREIGN KEY (`Token_ID`) REFERENCES `token` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `action` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `resource_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `code` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKcn3negq1pakp7cvcec8qgylcg` (`resource_id`),
  CONSTRAINT `FKcn3negq1pakp7cvcec8qgylcg` FOREIGN KEY (`resource_id`) REFERENCES `resource` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `action_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `activity` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `bp_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `executeDate` datetime(6) DEFAULT NULL,
  `executerRef_id` bigint DEFAULT NULL,
  `executer_id` bigint DEFAULT NULL,
  `infoNode_id` bigint DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `activityName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `comment` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `executerRef_displayName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `executerRef_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `ip` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKo8bum3cqamjovvc53oo0nw6wx` (`bp_id`),
  KEY `FKbny2vaa8r9rqbawek15a01icj` (`executer_id`),
  KEY `FK87h2wr9fmp6601m5sc3x7h06g` (`infoNode_id`),
  CONSTRAINT `FK87h2wr9fmp6601m5sc3x7h06g` FOREIGN KEY (`infoNode_id`) REFERENCES `activityinfonode` (`ID`),
  CONSTRAINT `FKbny2vaa8r9rqbawek15a01icj` FOREIGN KEY (`executer_id`) REFERENCES `user` (`ID`),
  CONSTRAINT `FKo8bum3cqamjovvc53oo0nw6wx` FOREIGN KEY (`bp_id`) REFERENCES `businessprocess` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `activity_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `activityinfonode` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `act_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKd1o89p2uplteult51rcyb6wya` (`act_id`),
  CONSTRAINT `FKd1o89p2uplteult51rcyb6wya` FOREIGN KEY (`act_id`) REFERENCES `activity` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `activityinfonode_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `appfunction` (
  `active` int DEFAULT NULL,
  `removed` bit(1) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `functionId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `parentFunctionId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `appfunction_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `appfunctiondomainassignment` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `appFunction_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `appDomain` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKa4s9u3mt5j1fqwsdvoy4xli1x` (`appFunction_id`),
  CONSTRAINT `FKa4s9u3mt5j1fqwsdvoy4xli1x` FOREIGN KEY (`appFunction_id`) REFERENCES `appfunction` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `appfunctiondomainassignment_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `applicationproposal` (
  `Round` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `amount_amount` decimal(38,2) DEFAULT NULL,
  `sequenceNo` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `application_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `draftedAt` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `submittedAt` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `amount_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `budgetOccupancyRef` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `costCenter` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `costCenterName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `purpose` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `receivingAccount_accountName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `receivingAccount_accountNo` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `receivingAccount_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKe1xgpjw8sqdnphrvidurharit` (`application_id`),
  CONSTRAINT `FKe1xgpjw8sqdnphrvidurharit` FOREIGN KEY (`application_id`) REFERENCES `expenseapplication` (`ID`),
  CONSTRAINT `applicationproposal_chk_1` CHECK ((`Round` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `applicationproposal_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `bankstatement` (
  `active` int DEFAULT NULL,
  `amount_amount` decimal(38,2) DEFAULT NULL,
  `fundDirection` tinyint DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `occurredAt` datetime(6) DEFAULT NULL,
  `statementBatch_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `accountNo` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `amount_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `amount_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bankRef` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `counterpartyAccount` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `counterpartyName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `rawContent` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKsqd9vx1gvekx0wuwxcls7wn2e` (`statementBatch_id`),
  CONSTRAINT `FKsqd9vx1gvekx0wuwxcls7wn2e` FOREIGN KEY (`statementBatch_id`) REFERENCES `bankstatementbatch` (`ID`),
  CONSTRAINT `bankstatement_chk_1` CHECK ((`fundDirection` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `bankstatement_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `bankstatementbatch` (
  `active` int DEFAULT NULL,
  `duplicateCount` int DEFAULT NULL,
  `errorCount` int DEFAULT NULL,
  `newCount` int DEFAULT NULL,
  `result` tinyint DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `importedAt` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `accountNo` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `errorMessage` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `fileName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `importedBy` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  CONSTRAINT `bankstatementbatch_chk_1` CHECK ((`result` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `bankstatementbatch_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `budgetconsumptionfixture` (
  `active` int DEFAULT NULL,
  `amount_amount` decimal(38,2) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `amount_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `costCenter` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `requestKey` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `budgetconsumptionfixture_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `budgetfixture` (
  `active` int DEFAULT NULL,
  `available_amount` decimal(38,2) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `available_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `available_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `costCenter` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `budgetfixture_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `budgetoccupancyfixture` (
  `active` int DEFAULT NULL,
  `amount_amount` decimal(38,2) DEFAULT NULL,
  `released` bit(1) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `amount_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `costCenter` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `occupancyRef` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `budgetoccupancyfixture_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `businessprocess` (
  `active` int DEFAULT NULL,
  `amount` decimal(38,2) DEFAULT NULL,
  `dutyCode` tinyint DEFAULT NULL,
  `isFinished` bit(1) DEFAULT NULL,
  `roundNo` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `decidedAt` datetime(6) DEFAULT NULL,
  `filing_id` bigint DEFAULT NULL,
  `finishDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `proposal_id` bigint DEFAULT NULL,
  `startDate` datetime(6) DEFAULT NULL,
  `submittedAt` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `applicantId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `costCenter` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `decisionComment` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `outcome` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `purpose` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FK10dffiqx85b43yijo7uni8d2e` (`proposal_id`),
  KEY `FK6vmlt2t9ff4tcwrokx25196ri` (`filing_id`),
  CONSTRAINT `FK10dffiqx85b43yijo7uni8d2e` FOREIGN KEY (`proposal_id`) REFERENCES `applicationproposal` (`ID`),
  CONSTRAINT `FK6vmlt2t9ff4tcwrokx25196ri` FOREIGN KEY (`filing_id`) REFERENCES `reimbursementorder` (`ID`),
  CONSTRAINT `businessprocess_chk_1` CHECK ((`dutyCode` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `businessprocess_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `casetaskslot` (
  `active` int DEFAULT NULL,
  `round` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `currentExtension_id` bigint DEFAULT NULL,
  `currentTask_id` bigint DEFAULT NULL,
  `hostId` bigint DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `slotKey` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `caseName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `declarationName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `hostType` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  UNIQUE KEY `UK82krn4ccbco71ytplxushyr4` (`slotKey`),
  KEY `FK5u0e4q3tvrmi104rgtbx4710p` (`currentExtension_id`),
  KEY `FKj94doww49jxybmswsjumsxb81` (`currentTask_id`),
  CONSTRAINT `FK5u0e4q3tvrmi104rgtbx4710p` FOREIGN KEY (`currentExtension_id`) REFERENCES `tsktaskextension` (`ID`),
  CONSTRAINT `FKj94doww49jxybmswsjumsxb81` FOREIGN KEY (`currentTask_id`) REFERENCES `tsktask` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `casetaskslot_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `code` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `rootOwner_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `codeid` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKranydui2b2rhv55df0rxf16nh` (`rootOwner_id`),
  CONSTRAINT `FKranydui2b2rhv55df0rxf16nh` FOREIGN KEY (`rootOwner_id`) REFERENCES `saasrootowner` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `code_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `companyregistration` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `fullName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `taxpayerNo` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `companyregistration_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `costcenterfixture` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `code` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `costcenterfixture_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `countrydata` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `baiduCountryCode` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `code` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `country` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `englishName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `moneyType` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `countrydata_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `currentaccounttransaction` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `application_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `registeredAt` datetime(6) DEFAULT NULL,
  `report_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `matchId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKi9oji1vv7fn5as874rxm39hj9` (`application_id`),
  KEY `FKgpr24o8y0j2y7fcbe6m80dahm` (`report_id`),
  CONSTRAINT `FKgpr24o8y0j2y7fcbe6m80dahm` FOREIGN KEY (`report_id`) REFERENCES `reimbursementorder` (`ID`),
  CONSTRAINT `FKi9oji1vv7fn5as874rxm39hj9` FOREIGN KEY (`application_id`) REFERENCES `expenseapplication` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `currentaccounttransaction_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `documentstorage` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `uploadTime` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `contentType` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `fileName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `content` longblob,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `documentstorage_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `dutyassignment` (
  `Assignment` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `code` tinyint DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `assignedAt` datetime(6) DEFAULT NULL,
  `assignee_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`ID`),
  KEY `FK709556lypd3o6wlffh711qk1v` (`assignee_id`),
  CONSTRAINT `FK709556lypd3o6wlffh711qk1v` FOREIGN KEY (`assignee_id`) REFERENCES `employee` (`ID`),
  CONSTRAINT `dutyassignment_chk_1` CHECK ((`Assignment` between 0 and 0)),
  CONSTRAINT `dutyassignment_chk_2` CHECK ((`code` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `dutyassignment_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee` (
  `Status` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `accountName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `accountNo` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `employeeId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  CONSTRAINT `employee_chk_1` CHECK ((`Status` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employeecostcenterassignmentfixture` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `costCenterCode` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `employeeId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employeecostcenterassignmentfixture_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `entitydescription` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `entityId` bigint DEFAULT NULL,
  `log_id` bigint DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `entityType` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FK1njf2o45ocgh9x3c8pm7slkg` (`log_id`),
  CONSTRAINT `FK1njf2o45ocgh9x3c8pm7slkg` FOREIGN KEY (`log_id`) REFERENCES `systemactivitylog` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `entitydescription_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `entry` (
  `active` int DEFAULT NULL,
  `amount_amount` decimal(38,2) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `account_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `occurredAt` datetime(6) DEFAULT NULL,
  `transaction_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `amount_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKkt77no1gbuox84unonnotqbh4` (`account_id`),
  KEY `FKyo2f0p4eua7xwyog8n3qwbkq` (`transaction_id`),
  CONSTRAINT `FKkt77no1gbuox84unonnotqbh4` FOREIGN KEY (`account_id`) REFERENCES `expensecurrentaccount` (`ID`),
  CONSTRAINT `FKyo2f0p4eua7xwyog8n3qwbkq` FOREIGN KEY (`transaction_id`) REFERENCES `currentaccounttransaction` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `entry_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `expenseapplication` (
  `Lifecycle` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `abandonedAt` datetime(6) DEFAULT NULL,
  `applicant_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `currentProposal_id` bigint DEFAULT NULL,
  `disbursedAt` datetime(6) DEFAULT NULL,
  `effectiveAt` datetime(6) DEFAULT NULL,
  `effectiveProposal_id` bigint DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `abandonReason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `abandonedBy` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `applicant_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `applicant_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKcggkwvsrcw7bxv8pxnp8snaq6` (`currentProposal_id`),
  KEY `FKovcep3s77cdmlly1gpgj63xpy` (`effectiveProposal_id`),
  CONSTRAINT `FKcggkwvsrcw7bxv8pxnp8snaq6` FOREIGN KEY (`currentProposal_id`) REFERENCES `applicationproposal` (`ID`),
  CONSTRAINT `FKovcep3s77cdmlly1gpgj63xpy` FOREIGN KEY (`effectiveProposal_id`) REFERENCES `applicationproposal` (`ID`),
  CONSTRAINT `expenseapplication_chk_1` CHECK ((`Lifecycle` between 0 and 8))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `expenseapplication_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `expensecurrentaccount` (
  `Lifecycle` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `balance_amount` decimal(38,2) DEFAULT NULL,
  `sourceType` tinyint DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `application_id` bigint DEFAULT NULL,
  `closedAt` datetime(6) DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `employee_id` bigint DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `openedAt` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `application_description` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `application_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `balance_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `balance_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `employee_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `employee_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  CONSTRAINT `expensecurrentaccount_chk_1` CHECK ((`Lifecycle` between 0 and 1)),
  CONSTRAINT `expensecurrentaccount_chk_2` CHECK ((`sourceType` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `expensecurrentaccount_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `expenseentry` (
  `Lifecycle` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `amount_amount` decimal(38,2) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `occurredAt` datetime(6) DEFAULT NULL,
  `reimbursementOrder_id` bigint DEFAULT NULL,
  `voidedAt` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `amount_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `expenseType` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `paymentMethod` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `scene` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `voidReason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `voidedBy` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FK5jpws5in25af2id2r7ms4ha87` (`reimbursementOrder_id`),
  CONSTRAINT `FK5jpws5in25af2id2r7ms4ha87` FOREIGN KEY (`reimbursementOrder_id`) REFERENCES `reimbursementorder` (`ID`),
  CONSTRAINT `expenseentry_chk_1` CHECK ((`Lifecycle` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `expenseentry_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `filestorage` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `uploadTime` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `contentType` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `content` longblob,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `filestorage_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `forkstatus` (
  `active` int DEFAULT NULL,
  `activeActivities` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `joinPoint` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `forkstatus_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `fundarrangement` (
  `Status` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `amount_amount` decimal(38,2) DEFAULT NULL,
  `fundDirection` tinyint DEFAULT NULL,
  `purpose` tinyint DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `declaredAt` datetime(6) DEFAULT NULL,
  `matchGroup_id` bigint DEFAULT NULL,
  `matchingDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `source_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `amount_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `counterpartyAccount` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `declaredBy` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `source_description` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `source_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKgob6thod7ahsen5723yeoiufe` (`matchGroup_id`),
  CONSTRAINT `FKgob6thod7ahsen5723yeoiufe` FOREIGN KEY (`matchGroup_id`) REFERENCES `matchgroup` (`ID`),
  CONSTRAINT `fundarrangement_chk_1` CHECK ((`Status` between 0 and 2)),
  CONSTRAINT `fundarrangement_chk_2` CHECK ((`fundDirection` between 0 and 1)),
  CONSTRAINT `fundarrangement_chk_3` CHECK ((`purpose` between 0 and 2))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `fundarrangement_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `invoice` (
  `Admission` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `faceAmount` decimal(38,2) DEFAULT NULL,
  `form` tinyint DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `intakeBatch_id` bigint DEFAULT NULL,
  `issuedAt` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `owner_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `buyerName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `buyerTaxpayerNo` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `faceCurrency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `invoiceCode` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `invoiceNo` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `owner_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `owner_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FK5qpyqswn8hekab38jhfsc5j5m` (`intakeBatch_id`),
  CONSTRAINT `FK5qpyqswn8hekab38jhfsc5j5m` FOREIGN KEY (`intakeBatch_id`) REFERENCES `invoiceintakebatch` (`ID`),
  CONSTRAINT `invoice_chk_1` CHECK ((`Admission` between 0 and 2)),
  CONSTRAINT `invoice_chk_2` CHECK ((`form` between 0 and 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `invoice_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `invoicecheck` (
  `active` int DEFAULT NULL,
  `buyerCheckResult` tinyint DEFAULT NULL,
  `dedupResult` tinyint DEFAULT NULL,
  `verificationResult` tinyint DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `checkedAt` datetime(6) DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `duplicate_id` bigint DEFAULT NULL,
  `invoice_id` bigint DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `dedupKey` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `rejectedReason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FK2n4oape85xmthq50de8t2om6l` (`duplicate_id`),
  KEY `FK9k1yfo2ef4k1mwwq5b5wvi69y` (`invoice_id`),
  CONSTRAINT `FK2n4oape85xmthq50de8t2om6l` FOREIGN KEY (`duplicate_id`) REFERENCES `invoice` (`ID`),
  CONSTRAINT `FK9k1yfo2ef4k1mwwq5b5wvi69y` FOREIGN KEY (`invoice_id`) REFERENCES `invoice` (`ID`),
  CONSTRAINT `invoicecheck_chk_1` CHECK ((`buyerCheckResult` between 0 and 2)),
  CONSTRAINT `invoicecheck_chk_2` CHECK ((`dedupResult` between 0 and 2)),
  CONSTRAINT `invoicecheck_chk_3` CHECK ((`verificationResult` between 0 and 2))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `invoicecheck_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `invoiceintakebatch` (
  `active` int DEFAULT NULL,
  `duplicateCount` int DEFAULT NULL,
  `errorCount` int DEFAULT NULL,
  `newCount` int DEFAULT NULL,
  `result` tinyint DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `importedAt` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `operator_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `errorMessage` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `fileName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `operator_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `operator_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  CONSTRAINT `invoiceintakebatch_chk_1` CHECK ((`result` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `invoiceintakebatch_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `m2m_matchgroup_statements` (
  `bankStatement_inv_id` bigint NOT NULL,
  `matchgroup_id` bigint NOT NULL,
  KEY `FK8f75q2gj6647yqhswmaprqw05` (`bankStatement_inv_id`),
  KEY `FK4hrqg3ksyigxby4authlmvwts` (`matchgroup_id`),
  CONSTRAINT `FK4hrqg3ksyigxby4authlmvwts` FOREIGN KEY (`matchgroup_id`) REFERENCES `matchgroup` (`ID`),
  CONSTRAINT `FK8f75q2gj6647yqhswmaprqw05` FOREIGN KEY (`bankStatement_inv_id`) REFERENCES `bankstatement` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `m2m_token_forkjoinpoints` (
  `forkStatus_inv_id` bigint NOT NULL,
  `token_id` bigint NOT NULL,
  KEY `FK2x37kjwvcrstwfex5hdkyfui8` (`forkStatus_inv_id`),
  KEY `FK6tymysqbgpmb7cncpu42brgbv` (`token_id`),
  CONSTRAINT `FK2x37kjwvcrstwfex5hdkyfui8` FOREIGN KEY (`forkStatus_inv_id`) REFERENCES `forkstatus` (`ID`),
  CONSTRAINT `FK6tymysqbgpmb7cncpu42brgbv` FOREIGN KEY (`token_id`) REFERENCES `token` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `m2m_tsktaskextension_owners` (
  `tSKTaskOwner_inv_id` bigint NOT NULL,
  `tsktaskextension_id` bigint NOT NULL,
  KEY `FKmnhiuri4glkcaw3op1wnqk9q4` (`tSKTaskOwner_inv_id`),
  KEY `FK5901v707298ih8rslsvq6w1p2` (`tsktaskextension_id`),
  CONSTRAINT `FK5901v707298ih8rslsvq6w1p2` FOREIGN KEY (`tsktaskextension_id`) REFERENCES `tsktaskextension` (`ID`),
  CONSTRAINT `FKmnhiuri4glkcaw3op1wnqk9q4` FOREIGN KEY (`tSKTaskOwner_inv_id`) REFERENCES `tsktaskowner` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `matchgroup` (
  `Status` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `netAmount_amount` decimal(38,2) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `arrangement_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `matchedAt` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `releasedAt` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `matchedBy` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `netAmount_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `netAmount_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `releasedBy` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKfiuykft94l6xs01f7b6g6dne4` (`arrangement_id`),
  CONSTRAINT `FKfiuykft94l6xs01f7b6g6dne4` FOREIGN KEY (`arrangement_id`) REFERENCES `fundarrangement` (`ID`),
  CONSTRAINT `matchgroup_chk_1` CHECK ((`Status` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `matchgroup_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `party` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `user_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `address` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `phone` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `simplePy` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKa2w23fjdpq53bj42sw6qswb2s` (`user_id`),
  CONSTRAINT `FKa2w23fjdpq53bj42sw6qswb2s` FOREIGN KEY (`user_id`) REFERENCES `user` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `party_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `quotarulefixture` (
  `active` int DEFAULT NULL,
  `outstandingAmountLimit_amount` decimal(38,2) DEFAULT NULL,
  `outstandingCountLimit` int DEFAULT NULL,
  `singleLimit_amount` decimal(38,2) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `employeeId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `outstandingAmountLimit_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `outstandingAmountLimit_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `singleLimit_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `singleLimit_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `quotarulefixture_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `reimbursementline` (
  `active` int DEFAULT NULL,
  `reimburseAmount_amount` decimal(38,2) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `expenseEntry_id` bigint DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `reimbursementOrder_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `reimburseAmount_currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reimburseAmount_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKkn28xkk0eohgpppx5fxnxpxd5` (`expenseEntry_id`),
  KEY `FKqt1rwhr6ogn9poi2rhvwjlcgb` (`reimbursementOrder_id`),
  CONSTRAINT `FKkn28xkk0eohgpppx5fxnxpxd5` FOREIGN KEY (`expenseEntry_id`) REFERENCES `expenseentry` (`ID`),
  CONSTRAINT `FKqt1rwhr6ogn9poi2rhvwjlcgb` FOREIGN KEY (`reimbursementOrder_id`) REFERENCES `reimbursementorder` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `reimbursementline_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `reimbursementline_pairedevidences_ref` (
  `pairedEvidences_faceAmount` decimal(38,2) DEFAULT NULL,
  `pairedEvidences_id` bigint DEFAULT NULL,
  `pairedEvidences_issuedAt` datetime(6) DEFAULT NULL,
  `reimbursementline_id` bigint NOT NULL,
  `pairedEvidences_faceCurrency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `pairedEvidences_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  UNIQUE KEY `UK8xvoyt5jmsqocj0iq3f2wyyg9` (`reimbursementline_id`,`pairedEvidences_faceAmount`,`pairedEvidences_faceCurrency`,`pairedEvidences_id`,`pairedEvidences_issuedAt`,`pairedEvidences_source`),
  CONSTRAINT `FKs5vhgyqdvy8xsgdgrl57nquka` FOREIGN KEY (`reimbursementline_id`) REFERENCES `reimbursementline` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `reimbursementorder` (
  `Lifecycle` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `directFiling` bit(1) DEFAULT NULL,
  `roundNo` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `abandonedAt` datetime(6) DEFAULT NULL,
  `applicant_id` bigint DEFAULT NULL,
  `approvedAt` datetime(6) DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `effectiveAt` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `rejectedAt` datetime(6) DEFAULT NULL,
  `settledAt` datetime(6) DEFAULT NULL,
  `sourceApplication_id` bigint DEFAULT NULL,
  `submittedAt` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `abandonReason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `abandonedBy` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `applicant_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `applicant_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `approvedBy` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `costCenter` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `costCenterName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `purpose` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `receivingAccountName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `receivingAccountNo` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `rejectReason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `rejectedBy` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sourceApplication_description` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sourceApplication_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  CONSTRAINT `reimbursementorder_chk_1` CHECK ((`Lifecycle` between 0 and 4))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `reimbursementorder_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `reimbursementorder_selectedevidences_ref` (
  `selectedEvidences_faceAmount` decimal(38,2) DEFAULT NULL,
  `reimbursementorder_id` bigint NOT NULL,
  `selectedEvidences_id` bigint DEFAULT NULL,
  `selectedEvidences_issuedAt` datetime(6) DEFAULT NULL,
  `selectedEvidences_faceCurrency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `selectedEvidences_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  UNIQUE KEY `UKivoi3kge7yo2a0ybvtfo288nl` (`reimbursementorder_id`,`selectedEvidences_faceAmount`,`selectedEvidences_faceCurrency`,`selectedEvidences_id`,`selectedEvidences_issuedAt`,`selectedEvidences_source`),
  CONSTRAINT `FK239r1ol8h8t92xs6g4guhg1rp` FOREIGN KEY (`reimbursementorder_id`) REFERENCES `reimbursementorder` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `resource` (
  `Status` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `code` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  CONSTRAINT `resource_chk_1` CHECK ((`Status` between 0 and 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `resource_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `rmb_account` (
  `Status` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `resumeState` tinyint DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `accountability_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `accountId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `accountability_displayName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `accountability_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `passwordHash` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  CONSTRAINT `rmb_account_chk_1` CHECK ((`Status` between 0 and 3)),
  CONSTRAINT `rmb_account_chk_2` CHECK ((`resumeState` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `rmb_account_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `rmb_agent_access_token` (
  `expiresAt` bigint NOT NULL,
  `issuedAt` bigint NOT NULL,
  `lastUsedAt` bigint DEFAULT NULL,
  `revokedAt` bigint DEFAULT NULL,
  `accountId` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tokenId` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tokenHash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `agentSessionId` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `scopes` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`tokenId`),
  UNIQUE KEY `UKcg6blnmr8dp8825lkxcpg262g` (`tokenHash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `rmb_grant` (
  `Status` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `action_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `role_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKcsqdalir9k8wftdyc3ooditbd` (`action_id`),
  KEY `FKfjkpbvlwujo8956urhvnymsfq` (`role_id`),
  CONSTRAINT `FKcsqdalir9k8wftdyc3ooditbd` FOREIGN KEY (`action_id`) REFERENCES `action` (`ID`),
  CONSTRAINT `FKfjkpbvlwujo8956urhvnymsfq` FOREIGN KEY (`role_id`) REFERENCES `rmb_role` (`ID`),
  CONSTRAINT `rmb_grant_chk_1` CHECK ((`Status` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `rmb_grant_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `rmb_role` (
  `Status` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `code` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  CONSTRAINT `rmb_role_chk_1` CHECK ((`Status` between 0 and 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `rmb_role_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `role` (
  `active` int DEFAULT NULL,
  `isBuildin` bit(1) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `rootOwner_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `roleId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKrx3eqvtd0f3d1txex7ciuyhce` (`rootOwner_id`),
  CONSTRAINT `FKrx3eqvtd0f3d1txex7ciuyhce` FOREIGN KEY (`rootOwner_id`) REFERENCES `saasrootowner` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `role_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `roleassignment` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `account_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `role_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKoj921mxupou56bif1vowpteiw` (`account_id`),
  KEY `FKcnkscn31x01tncnyyk3hj6uxk` (`role_id`),
  CONSTRAINT `FKcnkscn31x01tncnyyk3hj6uxk` FOREIGN KEY (`role_id`) REFERENCES `rmb_role` (`ID`),
  CONSTRAINT `FKoj921mxupou56bif1vowpteiw` FOREIGN KEY (`account_id`) REFERENCES `rmb_account` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `roleassignment_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `rolefunctionassignment` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `function_id` bigint DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `rootOwner_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `roleId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKjgj7uaiqxk4jr9jqr8lmf2gju` (`function_id`),
  KEY `FK45yxy1mm1c5rr4vbt69m0qb7f` (`rootOwner_id`),
  CONSTRAINT `FK45yxy1mm1c5rr4vbt69m0qb7f` FOREIGN KEY (`rootOwner_id`) REFERENCES `saasrootowner` (`ID`),
  CONSTRAINT `FKjgj7uaiqxk4jr9jqr8lmf2gju` FOREIGN KEY (`function_id`) REFERENCES `appfunction` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `rolefunctionassignment_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `saasrootowner` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `saasrootowner_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `statemachinelog` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `date` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `targetid` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `targetState` varchar(1024) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `smid` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `type` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `userid` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `statemachinelog_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `systemactivitylog` (
  `Status` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `actionDate` datetime(6) DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `derived_id` bigint DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `rootOwner_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `actionTitle` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionid` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `comment` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `userAgent` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `userAgentName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `userIP` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `userid` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  UNIQUE KEY `UKotduulg4t8eh3o1k1flyqwnu5` (`derived_id`),
  KEY `FKry8cuk5qo8i0gl161yx3ledq9` (`rootOwner_id`),
  CONSTRAINT `FKmn78mir793am057i3hlbtncr7` FOREIGN KEY (`derived_id`) REFERENCES `systemactivitylogderived` (`ID`),
  CONSTRAINT `FKry8cuk5qo8i0gl161yx3ledq9` FOREIGN KEY (`rootOwner_id`) REFERENCES `saasrootowner` (`ID`),
  CONSTRAINT `systemactivitylog_chk_1` CHECK ((`Status` between 0 and 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `systemactivitylog_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `systemactivitylogderived` (
  `actionDateFragment_absDay` int DEFAULT NULL,
  `actionDateFragment_absHour` int DEFAULT NULL,
  `actionDateFragment_absMonth` int DEFAULT NULL,
  `actionDateFragment_absWeek` int DEFAULT NULL,
  `actionDateFragment_day` int DEFAULT NULL,
  `actionDateFragment_hour` int DEFAULT NULL,
  `actionDateFragment_month` int DEFAULT NULL,
  `actionDateFragment_week` int DEFAULT NULL,
  `actionDateFragment_year` int DEFAULT NULL,
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `origin_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `actionDateFragment_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `browser` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `browserVersion` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FK8c9yt2thesf9i3h32x5n4836p` (`origin_id`),
  CONSTRAINT `FK8c9yt2thesf9i3h32x5n4836p` FOREIGN KEY (`origin_id`) REFERENCES `systemactivitylog` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `systemactivitylogderived_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `systemrequestlog` (
  `active` int DEFAULT NULL,
  `hasException` bit(1) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `beginSysNanoTime` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `endSysNanoTime` bigint DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `requestTime` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `exceptionStacks` varchar(2048) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `exceptionClass` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `exceptionMessage` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `requestName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `serviceClass` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `serviceMethod` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `userID` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `userIP` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `systemrequestlog_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `taxverifyfixture` (
  `active` int DEFAULT NULL,
  `valid` bit(1) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `invoiceNo` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `taxverifyfixture_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `timerlog` (
  `active` int DEFAULT NULL,
  `hasException` bit(1) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `beginTime` datetime(6) DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `finishTime` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `exceptionStacks` varchar(2048) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `exceptionClass` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `exceptionMessage` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `timerMethod` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `timerName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `timerlog_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `token` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `bp_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `targetActivity_activityId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `targetActivity_description` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `targetActivity_workaround` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKk8qcrvenbgmlvqkjlu8168t0u` (`bp_id`),
  CONSTRAINT `FKk8qcrvenbgmlvqkjlu8168t0u` FOREIGN KEY (`bp_id`) REFERENCES `businessprocess` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `token_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `tsktask` (
  `Status` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `dueDate` datetime(6) DEFAULT NULL,
  `extension_id` bigint DEFAULT NULL,
  `finishTime` datetime(6) DEFAULT NULL,
  `genDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `planDate` datetime(6) DEFAULT NULL,
  `startTime` datetime(6) DEFAULT NULL,
  `taskRootOwner_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `taskName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `taskType` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKmuv60ff75n9k0smrsi6hm3790` (`extension_id`),
  KEY `FK9v3ldsj7edk3iin7xm1bsp1q8` (`taskRootOwner_id`),
  CONSTRAINT `FK9v3ldsj7edk3iin7xm1bsp1q8` FOREIGN KEY (`taskRootOwner_id`) REFERENCES `saasrootowner` (`ID`),
  CONSTRAINT `FKmuv60ff75n9k0smrsi6hm3790` FOREIGN KEY (`extension_id`) REFERENCES `tsktaskextension` (`ID`),
  CONSTRAINT `tsktask_chk_1` CHECK ((`Status` between 0 and 3))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `tsktask_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `tsktaskextension` (
  `Status` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `automated` bit(1) DEFAULT NULL,
  `executionAttempts` int DEFAULT NULL,
  `round` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `businessProcess_id` bigint DEFAULT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `executionClaimExpiresAt` datetime(6) DEFAULT NULL,
  `executionClaimedAt` datetime(6) DEFAULT NULL,
  `executionFinishedAt` datetime(6) DEFAULT NULL,
  `executionStartedAt` datetime(6) DEFAULT NULL,
  `hostId` bigint DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `targetId` bigint DEFAULT NULL,
  `task_id` bigint DEFAULT NULL,
  `token_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `actionNames` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `caseName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customDescription` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `declarationDescription` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `declarationName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `executionClaimToken` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `executionError` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `executionKey` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `executionState` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `handlerType` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `hostType` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `slotKey` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `targetType` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `taskDescription` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `taskName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `taskType` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKb903n1qdyueytc0071m0y19f2` (`task_id`),
  KEY `FKopk4xjt1scmoewgsibmtphsk7` (`businessProcess_id`),
  KEY `FK4p28sdtfviiwmf55x7i7wkp7s` (`token_id`),
  CONSTRAINT `FK4p28sdtfviiwmf55x7i7wkp7s` FOREIGN KEY (`token_id`) REFERENCES `token` (`ID`),
  CONSTRAINT `FKb903n1qdyueytc0071m0y19f2` FOREIGN KEY (`task_id`) REFERENCES `tsktask` (`ID`),
  CONSTRAINT `FKopk4xjt1scmoewgsibmtphsk7` FOREIGN KEY (`businessProcess_id`) REFERENCES `businessprocess` (`ID`),
  CONSTRAINT `tsktaskextension_chk_1` CHECK ((`Status` between 0 and 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `tsktaskextension_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `tsktaskowner` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `participantRef_id` bigint DEFAULT NULL,
  `party_id` bigint DEFAULT NULL,
  `role_id` bigint DEFAULT NULL,
  `rootOwner_id` bigint DEFAULT NULL,
  `user_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `participantRef_displayName` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `participantRef_source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKeqm14yjisf9vbjspd8qb8ixlh` (`rootOwner_id`),
  KEY `FKcg7r3ol7nwjxxn90shimvkehl` (`party_id`),
  KEY `FKae2ta9lsqkabhb3by2l15m8nw` (`role_id`),
  KEY `FK7h88dv8qdn1w6er178ma7jkpg` (`user_id`),
  CONSTRAINT `FK7h88dv8qdn1w6er178ma7jkpg` FOREIGN KEY (`user_id`) REFERENCES `user` (`ID`),
  CONSTRAINT `FKae2ta9lsqkabhb3by2l15m8nw` FOREIGN KEY (`role_id`) REFERENCES `role` (`ID`),
  CONSTRAINT `FKcg7r3ol7nwjxxn90shimvkehl` FOREIGN KEY (`party_id`) REFERENCES `party` (`ID`),
  CONSTRAINT `FKeqm14yjisf9vbjspd8qb8ixlh` FOREIGN KEY (`rootOwner_id`) REFERENCES `saasrootowner` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `tsktaskowner_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `upsystemupdatestatus` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `curVersion` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `upsystemupdatestatus_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `upupdatestaterecord` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `updateDate` datetime(6) DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `fromVersionTag` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `updaterTag` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `upgrader` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `upupdatestaterecord_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user` (
  `Status` tinyint DEFAULT NULL,
  `active` int DEFAULT NULL,
  `isInternal` bit(1) DEFAULT NULL,
  `locked` bit(1) DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `rootOwner_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `passwd` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `phone` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `userid` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FK2grlcnuh2tis8ptxpqq2ai8g2` (`rootOwner_id`),
  CONSTRAINT `FK2grlcnuh2tis8ptxpqq2ai8g2` FOREIGN KEY (`rootOwner_id`) REFERENCES `saasrootowner` (`ID`),
  CONSTRAINT `user_chk_1` CHECK ((`Status` between 0 and 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `userroleassignment` (
  `active` int DEFAULT NULL,
  `ID` bigint NOT NULL,
  `OPTLOCK` bigint NOT NULL,
  `createDate` datetime(6) DEFAULT NULL,
  `modifiedDate` datetime(6) DEFAULT NULL,
  `rootOwner_id` bigint DEFAULT NULL,
  `user_id` bigint DEFAULT NULL,
  `creator` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `modifier` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `DTYPE` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `roleId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`ID`),
  KEY `FKrrqldc7cp33d0omsfoet45n86` (`rootOwner_id`),
  KEY `FKexx4adbghbob1hgnipwxgshx1` (`user_id`),
  CONSTRAINT `FKexx4adbghbob1hgnipwxgshx1` FOREIGN KEY (`user_id`) REFERENCES `user` (`ID`),
  CONSTRAINT `FKrrqldc7cp33d0omsfoet45n86` FOREIGN KEY (`rootOwner_id`) REFERENCES `saasrootowner` (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `userroleassignment_SEQ` (
  `next_val` bigint DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;


-- Hi/lo 序列表初始行：Hibernate 建表时插入，--no-data 导出会丢失，这里补回。
-- 缺这些行时 validate 启动报 Could not read a hi value。
INSERT INTO `action_SEQ` (next_val) VALUES (101);
INSERT INTO `activity_SEQ` (next_val) VALUES (1);
INSERT INTO `activityinfonode_SEQ` (next_val) VALUES (1);
INSERT INTO `appfunction_SEQ` (next_val) VALUES (1);
INSERT INTO `appfunctiondomainassignment_SEQ` (next_val) VALUES (1);
INSERT INTO `applicationproposal_SEQ` (next_val) VALUES (1);
INSERT INTO `bankstatement_SEQ` (next_val) VALUES (1);
INSERT INTO `bankstatementbatch_SEQ` (next_val) VALUES (1);
INSERT INTO `budgetconsumptionfixture_SEQ` (next_val) VALUES (1);
INSERT INTO `budgetfixture_SEQ` (next_val) VALUES (1);
INSERT INTO `budgetoccupancyfixture_SEQ` (next_val) VALUES (1);
INSERT INTO `businessprocess_SEQ` (next_val) VALUES (1);
INSERT INTO `casetaskslot_SEQ` (next_val) VALUES (1);
INSERT INTO `code_SEQ` (next_val) VALUES (1);
INSERT INTO `companyregistration_SEQ` (next_val) VALUES (1);
INSERT INTO `costcenterfixture_SEQ` (next_val) VALUES (1);
INSERT INTO `countrydata_SEQ` (next_val) VALUES (1);
INSERT INTO `currentaccounttransaction_SEQ` (next_val) VALUES (1);
INSERT INTO `documentstorage_SEQ` (next_val) VALUES (1);
INSERT INTO `dutyassignment_SEQ` (next_val) VALUES (1);
INSERT INTO `employee_SEQ` (next_val) VALUES (1);
INSERT INTO `employeecostcenterassignmentfixture_SEQ` (next_val) VALUES (1);
INSERT INTO `entitydescription_SEQ` (next_val) VALUES (1);
INSERT INTO `entry_SEQ` (next_val) VALUES (1);
INSERT INTO `expenseapplication_SEQ` (next_val) VALUES (1);
INSERT INTO `expensecurrentaccount_SEQ` (next_val) VALUES (1);
INSERT INTO `expenseentry_SEQ` (next_val) VALUES (1);
INSERT INTO `filestorage_SEQ` (next_val) VALUES (1);
INSERT INTO `forkstatus_SEQ` (next_val) VALUES (1);
INSERT INTO `fundarrangement_SEQ` (next_val) VALUES (1);
INSERT INTO `invoice_SEQ` (next_val) VALUES (1);
INSERT INTO `invoicecheck_SEQ` (next_val) VALUES (1);
INSERT INTO `invoiceintakebatch_SEQ` (next_val) VALUES (1);
INSERT INTO `matchgroup_SEQ` (next_val) VALUES (1);
INSERT INTO `party_SEQ` (next_val) VALUES (1);
INSERT INTO `quotarulefixture_SEQ` (next_val) VALUES (1);
INSERT INTO `reimbursementline_SEQ` (next_val) VALUES (1);
INSERT INTO `reimbursementorder_SEQ` (next_val) VALUES (1);
INSERT INTO `resource_SEQ` (next_val) VALUES (101);
INSERT INTO `rmb_account_SEQ` (next_val) VALUES (51);
INSERT INTO `rmb_grant_SEQ` (next_val) VALUES (101);
INSERT INTO `rmb_role_SEQ` (next_val) VALUES (101);
INSERT INTO `role_SEQ` (next_val) VALUES (1);
INSERT INTO `roleassignment_SEQ` (next_val) VALUES (101);
INSERT INTO `rolefunctionassignment_SEQ` (next_val) VALUES (1);
INSERT INTO `saasrootowner_SEQ` (next_val) VALUES (1);
INSERT INTO `statemachinelog_SEQ` (next_val) VALUES (151);
INSERT INTO `systemactivitylog_SEQ` (next_val) VALUES (1);
INSERT INTO `systemactivitylogderived_SEQ` (next_val) VALUES (1);
INSERT INTO `systemrequestlog_SEQ` (next_val) VALUES (1);
INSERT INTO `taxverifyfixture_SEQ` (next_val) VALUES (1);
INSERT INTO `timerlog_SEQ` (next_val) VALUES (1);
INSERT INTO `token_SEQ` (next_val) VALUES (1);
INSERT INTO `tsktask_SEQ` (next_val) VALUES (1);
INSERT INTO `tsktaskextension_SEQ` (next_val) VALUES (1);
INSERT INTO `tsktaskowner_SEQ` (next_val) VALUES (1);
INSERT INTO `upsystemupdatestatus_SEQ` (next_val) VALUES (51);
INSERT INTO `upupdatestaterecord_SEQ` (next_val) VALUES (101);
INSERT INTO `user_SEQ` (next_val) VALUES (1);
INSERT INTO `userroleassignment_SEQ` (next_val) VALUES (1);

SET FOREIGN_KEY_CHECKS = 1;

-- 生产唯一约束（README「访问控制模型」要求，防并发写入产生重复记录）。
-- 模型层未声明这些约束，由本脚本在数据库侧补齐；validate 不校验唯一性，不影响启动。
ALTER TABLE rmb_account ADD CONSTRAINT uk_rmb_account_accountid UNIQUE (accountId);
ALTER TABLE employee ADD CONSTRAINT uk_employee_employeeid UNIQUE (employeeId);
ALTER TABLE rmb_role ADD CONSTRAINT uk_rmb_role_code UNIQUE (code);
ALTER TABLE resource ADD CONSTRAINT uk_resource_code UNIQUE (code);
ALTER TABLE action ADD CONSTRAINT uk_action_resource_code UNIQUE (resource_id, code);
ALTER TABLE roleassignment ADD CONSTRAINT uk_roleassignment_account_role UNIQUE (account_id, role_id);
ALTER TABLE rmb_grant ADD CONSTRAINT uk_rmb_grant_role_action UNIQUE (role_id, action_id);
ALTER TABLE dutyassignment ADD CONSTRAINT uk_dutyassignment_code UNIQUE (code);
